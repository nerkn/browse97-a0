"""Auto-answer of native page dialogs (alert/confirm/prompt/beforeunload). Port of dialog.ts."""

import asyncio
import re

from ._cdp import CDPSession


class DialogGuard:
    """Answers dialogs while armed, logs what it answered, settles before a result is returned."""

    def __init__(self, client: CDPSession) -> None:
        self.client = client
        self.accept = False
        self.inflight = 0
        self.log: list[str] = []

    async def on_event(self, method: str, params: dict) -> None:
        if method != "Page.javascriptDialogOpening":
            return
        accept = self.accept
        self.inflight += 1
        try:
            await self.client.send("Page.handleJavaScriptDialog", {"accept": accept})
            kind = "leave-page" if params.get("type") == "beforeunload" else str(params.get("type") or "dialog")
            msg = re.sub(r"\s+", " ", str(params.get("message") or params.get("url") or "")).strip()[:200]
            self.log.append(f'{"Accepted" if accept else "Dismissed"} {kind} dialog: "{msg}"')
        except asyncio.CancelledError:
            raise
        except Exception:
            pass
        finally:
            self.inflight -= 1

    async def settle(self) -> None:
        end = asyncio.get_event_loop().time() + 1.0
        while self.inflight > 0 and asyncio.get_event_loop().time() < end:
            await asyncio.sleep(0.02)

    def arm(self, accept: bool) -> None:
        self.accept = accept

    def disarm(self) -> None:
        self.accept = False

    def drain(self) -> str:
        out = "\n".join(self.log)
        self.log = []
        return out
