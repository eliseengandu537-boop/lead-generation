import { controlDb } from "@/lib/db";
import { readTrackingToken } from "@/platform/calling/show-up/tracking";

// A transparent 1x1 GIF. Opening a show-up email loads it once (mail apps may also preload it).
const pixel = Buffer.from("R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7", "base64");

type Context = { params: Promise<{ token: string }> };
export async function GET(_request: Request, { params }: Context) {
  const read = readTrackingToken((await params).token);
  if (read?.part === "o") {
    const now = new Date();
    await controlDb.platformShowUpSend
      .updateMany({ where: { id: read.sendId, status: "SENT" }, data: { opens: { increment: 1 } } })
      .then(() =>
        controlDb.platformShowUpSend.updateMany({
          where: { id: read.sendId, status: "SENT", openedAt: null },
          data: { openedAt: now },
        }),
      )
      .catch(() => null);
  }
  return new Response(new Uint8Array(pixel), {
    headers: { "Content-Type": "image/gif", "Cache-Control": "no-store, max-age=0", "Content-Length": String(pixel.length) },
  });
}
