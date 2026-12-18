"""Minimal RFC6455 WebSocket client over asyncio, for the CDP connection. No core imports."""

import asyncio
import base64
import hashlib
import os
import struct

GUID = "258EAFA5-E914-47DA-95CA-C5AB0DC85B11"


class WsError(Exception):
    pass


class WebSocket:
    """One client connection: text frames both ways, closed when the peer goes or `close()` is called."""

    def __init__(self) -> None:
        self.reader: asyncio.StreamReader | None = None
        self.writer: asyncio.StreamWriter | None = None
        self.closed = False
        self.reason = ""

    async def connect(self, host: str, port: int, path: str, timeout: float = 5.0) -> None:
        """Open the TCP connection and perform the opening handshake."""
        self.reader, self.writer = await asyncio.wait_for(
            asyncio.open_connection(host, port), timeout)
        key = base64.b64encode(os.urandom(16)).decode()
        request = (f"GET {path} HTTP/1.1\r\n"
                   f"Host: {host}:{port}\r\n"
                   "Upgrade: websocket\r\n"
                   "Connection: Upgrade\r\n"
                   f"Sec-WebSocket-Key: {key}\r\n"
                   "Sec-WebSocket-Version: 13\r\n\r\n")
        self.writer.write(request.encode())
        await self.writer.drain()
        line = await asyncio.wait_for(self.reader.readline(), timeout)
        if b"101" not in line:
            raise WsError(f"websocket handshake refused: {line.decode(errors='replace').strip()}")
        accept = base64.b64encode(hashlib.sha1((key + GUID).encode()).digest()).decode()
        while True:
            header = await asyncio.wait_for(self.reader.readline(), timeout)
            if header in (b"\r\n", b"\n", b""):
                break
            name, _, value = header.decode().strip().partition(":")
            if name.lower() == "sec-websocket-accept" and value.strip() != accept:
                raise WsError("websocket handshake: bad accept key")

    async def send(self, text: str) -> None:
        """One masked text frame."""
        if self.closed or not self.writer:
            raise WsError("websocket is closed")
        payload = text.encode()
        header = bytearray([0x81])
        length = len(payload)
        if length < 126:
            header.append(0x80 | length)
        elif length < 65536:
            header.append(0x80 | 126)
            header += struct.pack(">H", length)
        else:
            header.append(0x80 | 127)
            header += struct.pack(">Q", length)
        mask = os.urandom(4)
        header += mask
        header += bytes(b ^ mask[i % 4] for i, b in enumerate(payload))
        self.writer.write(bytes(header))
        await self.writer.drain()

    async def receive(self) -> str | None:
        """The next text message, or None when the connection has closed. Answers pings, follows closes."""
        while True:
            if self.closed or not self.reader:
                return None
            head = await self.reader.readexactly(2)
            fin_opcode, masklen = head
            opcode = fin_opcode & 0x0F
            length = masklen & 0x7F
            if length == 126:
                length = struct.unpack(">H", await self.reader.readexactly(2))[0]
            elif length == 127:
                length = struct.unpack(">Q", await self.reader.readexactly(8))[0]
            if masklen & 0x80:  # the peer must not mask, but be liberal
                mask = await self.reader.readexactly(4)
                body = bytes(b ^ mask[i % 4] for i, b in enumerate(await self.reader.readexactly(length)))
            else:
                body = await self.reader.readexactly(length)
            if opcode == 0x8:  # close
                self.reason = body.decode(errors="replace")
                await self.close()
                return None
            if opcode == 0x9:  # ping: answer with a pong
                await self._control(0xA, body)
                continue
            if opcode == 0xA:  # pong
                continue
            if opcode == 0x1:
                return body.decode()
            if opcode == 0x0:  # continuation: CDP sends none; one message per frame here
                return body.decode()
            if opcode == 0x2:  # binary frames do not occur in CDP
                raise WsError("unexpected binary frame")

    async def _control(self, opcode: int, body: bytes) -> None:
        if self.closed or not self.writer:
            return
        frame = bytearray([0x80 | opcode, 0x80 | len(body)]) + os.urandom(4)
        frame += bytes(b ^ frame[-4 + i % 4] for i, b in enumerate(body))
        self.writer.write(bytes(frame))
        await self.writer.drain()

    async def close(self) -> None:
        if self.closed:
            return
        self.closed = True
        try:
            await self._control(0x8, b"")
        except Exception:
            pass
        if self.writer:
            try:
                self.writer.close()
            except Exception:
                pass
