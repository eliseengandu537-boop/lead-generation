// The signed-in person's own account: changing their password from Settings.
import { z } from "zod";
import { compare, hash as passwordHash } from "bcryptjs";
import { controlDb } from "@/lib/db";
import { currentUser, HttpError, rateLimit } from "@/lib/auth";

const input = z
  .object({
    action: z.literal("change-password"),
    currentPassword: z.string().min(1).max(128),
    newPassword: z
      .string()
      .min(16, "Use at least 16 characters for the new password.")
      .max(128, "Use at most 128 characters for the new password."),
  })
  .strict();

export async function accountWrite(raw: unknown) {
  const user = await currentUser();
  await rateLimit(`account-password:${user.id}`, 8, 15);
  const parsed = input.safeParse(raw);
  if (!parsed.success) throw new HttpError(400, parsed.error.issues[0].message);
  const { currentPassword, newPassword } = parsed.data;
  const saved = await controlDb.user.findUniqueOrThrow({ where: { id: user.id }, select: { passwordHash: true } });
  if (!(await compare(currentPassword, saved.passwordHash)))
    throw new HttpError(400, "Your current password is not right. Nothing was changed.");
  if (currentPassword === newPassword) throw new HttpError(400, "Choose a password you are not using now.");
  const digest = await passwordHash(newPassword, 12);
  await controlDb.$transaction([
    // A new session version signs every device out; the page signs this one straight back in.
    controlDb.user.update({
      where: { id: user.id },
      data: { passwordHash: digest, sessionVersion: { increment: 1 } },
      select: { id: true },
    }),
    controlDb.identityToken.updateMany({
      where: { userId: user.id, purpose: "RESET", consumedAt: null },
      data: { consumedAt: new Date() },
    }),
  ]);
  return { message: "Password changed. Your other devices are signed out." };
}
