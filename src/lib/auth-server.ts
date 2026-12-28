import { NextRequest, NextResponse } from "next/server";
import type { AuthUser } from "./types";
import { getFirebaseConfig } from "./firestore-sync";

async function getAdminAuth() {
  const { projectId, configured } = getFirebaseConfig();
  if (!configured) return null;
  try {
    const { getApps, initializeApp, applicationDefault } = await import("firebase-admin/app");
    const { getAuth } = await import("firebase-admin/auth");
    const app =
      getApps().length > 0
        ? getApps()[0]
        : initializeApp({
            credential: applicationDefault(),
            projectId,
          });
    return getAuth(app);
  } catch {
    return null;
  }
}

export async function verifyRequestAuth(req: NextRequest): Promise<AuthUser | null> {
  const authHeader = req.headers.get("authorization") || req.headers.get("Authorization") || "";
  const match = authHeader.match(/^Bearer\s+(.+)$/i);
  if (!match) return null;

  const idToken = match[1].trim();
  if (!idToken) return null;

  const adminAuth = await getAdminAuth();
  if (!adminAuth) return null;

  try {
    const decoded = await adminAuth.verifyIdToken(idToken);
    return {
      uid: decoded.uid,
      email: decoded.email || "",
      name: decoded.name || decoded.email?.split("@")[0] || "Pengguna",
      picture: decoded.picture || "",
    };
  } catch {
    return null;
  }
}

export async function requireAuth(
  req: NextRequest
): Promise<{ user: AuthUser } | { response: NextResponse }> {
  const user = await verifyRequestAuth(req);
  if (!user) {
    return {
      response: NextResponse.json(
        { error: "Sesi belum terautentikasi. Silakan login dengan akun Google terlebih dahulu." },
        { status: 401 }
      ),
    };
  }
  return { user };
}
