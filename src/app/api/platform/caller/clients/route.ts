import { handle, json } from "@/lib/http";
import { sameOrigin } from "@/lib/auth";
import { deskClientWork, deskClients } from "@/platform/calling/clients";
export async function GET() {
  const response = await handle(deskClients);
  response.headers.set("Cache-Control", "no-store");
  return response;
}
export async function POST(request: Request) {
  const response = await handle(async () => {
    await sameOrigin();
    return deskClientWork(await json(request));
  });
  response.headers.set("Cache-Control", "no-store");
  return response;
}
