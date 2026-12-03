import { symmetricDecrypt, symmetricEncrypt } from "better-auth/crypto";
import { AppError } from "@/server/lib/errors";
import { getOptionalEnvValue } from "@/server/lib/runtime-env";
import { MIN_BETTER_AUTH_SECRET_LENGTH } from "@/shared/selfhost-checks";

// CMS credentials and Slack webhook URLs are stored encrypted with the
// install's BETTER_AUTH_SECRET. The Docker edition generates it on first
// start in every auth mode, so it is always there on a self-host.

async function readKey(): Promise<string> {
  const secret = (await getOptionalEnvValue("BETTER_AUTH_SECRET"))?.trim();
  if (!secret || secret.length < MIN_BETTER_AUTH_SECRET_LENGTH) {
    throw new AppError(
      "VALIDATION_ERROR",
      `Set BETTER_AUTH_SECRET to at least ${MIN_BETTER_AUTH_SECRET_LENGTH} characters. It encrypts saved CMS and Slack credentials.`,
    );
  }
  return secret;
}

export async function sealSecret(value: string): Promise<string> {
  return symmetricEncrypt({ key: await readKey(), data: value });
}

export async function openSecret(sealed: string): Promise<string> {
  try {
    return await symmetricDecrypt({ key: await readKey(), data: sealed });
  } catch {
    // A rotated BETTER_AUTH_SECRET makes stored secrets unreadable.
    throw new AppError(
      "VALIDATION_ERROR",
      "A saved credential can't be read, probably because BETTER_AUTH_SECRET changed. Connect it again.",
    );
  }
}
