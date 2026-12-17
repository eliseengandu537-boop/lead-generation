import { handle, json } from "@/lib/http";
import { sameOrigin } from "@/lib/auth";
import { deskSettingsRead, deskSettingsWrite } from "@/platform/calling/desk-settings";
export async function GET() {
  const response = await handle(() => deskSettingsRead());
  response.headers.set("Cache-Control", "no-store");
  return response;
}
export async function POST(request: Request) {
  const response = await handle(async () => {
    await sameOrigin();
    return deskSettingsWrite(await json(request));
  });
  response.headers.set("Cache-Control", "no-store");
  return response;
}
