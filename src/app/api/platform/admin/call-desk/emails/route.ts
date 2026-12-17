import { handle } from "@/lib/http";
import { deskEmailPreview } from "@/platform/calling/desk-settings";
export async function GET(request: Request) {
  const response = await handle(() =>
    deskEmailPreview(new URL(request.url).searchParams),
  );
  response.headers.set("Cache-Control", "no-store");
  return response;
}
