import { z } from "zod";
import { controlDb } from "@/lib/db";
import { readTrackingToken } from "@/platform/calling/show-up/tracking";

const linksSchema = z.array(z.object({ kind: z.string().max(20), url: z.string().max(2000) }));
const home = "https://monettic.com";

type Context = { params: Promise<{ token: string }> };
/** A click in a show-up email: counted, then sent on to the link stored with that email. */
export async function GET(_request: Request, { params }: Context) {
  const read = readTrackingToken((await params).token);
  if (!read || read.part === "o") return Response.redirect(home, 302);
  const send = await controlDb.platformShowUpSend
    .findUnique({ where: { id: read.sendId }, select: { id: true, links: true, clicks: true, kind: true } })
    .catch(() => null);
  const links = linksSchema.safeParse(send?.links);
  const target = links.success ? links.data[read.part] : undefined;
  if (!send || !target || !/^https:\/\//i.test(target.url)) return Response.redirect(home, 302);
  const clicks = { ...((send.clicks as Record<string, number> | null) ?? {}) };
  clicks[target.kind] = (Number(clicks[target.kind]) || 0) + 1;
  await controlDb.platformShowUpSend
    .update({ where: { id: send.id }, data: { clicks, clickedAt: new Date() }, select: { id: true } })
    .catch(() => null);
  return Response.redirect(target.url, 302);
}
