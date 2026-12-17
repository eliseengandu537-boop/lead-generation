import { handle, json } from "@/lib/http";
import { sameOrigin } from "@/lib/auth";
import { accountWrite } from "@/platform/account";
export async function POST(request: Request) {
  const response = await handle(async () => {
    await sameOrigin();
    return accountWrite(await json(request));
  });
  response.headers.set("Cache-Control", "no-store");
  return response;
}
