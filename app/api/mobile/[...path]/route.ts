import { handleMobileRequest } from "@/lib/mobile-api";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type Context = { params: Promise<{ path: string[] }> };

async function handle(request: Request, { params }: Context) {
  const { path } = await params;
  return handleMobileRequest(request, path);
}

export { handle as GET, handle as POST, handle as PATCH, handle as DELETE };
