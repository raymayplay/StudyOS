"use client";

import { useActionState, useState } from "react";
import { Eye, EyeOff, KeyRound } from "lucide-react";

import { authenticate, type AuthFormState } from "@/lib/session-actions";

const field = "mt-1.5 w-full rounded-xl border border-white/10 bg-slate-950/60 px-3.5 py-3 text-base text-white placeholder:text-slate-500";

export function LoginForm({ firstRun, needsSetupCode }: { firstRun: boolean; needsSetupCode: boolean }) {
  const [state, action, pending] = useActionState<AuthFormState, FormData>(authenticate, { error: "", mode: firstRun ? "register" : "signin" });
  const [mode, setMode] = useState<"signin" | "register">(state.mode);
  const [showPassword, setShowPassword] = useState(false);
  const register = mode === "register";

  return <div className="card w-full max-w-md rounded-3xl p-6 sm:p-8">
    <div className="flex h-14 w-14 items-center justify-center rounded-2xl bg-gradient-to-br from-violet-400 via-indigo-500 to-cyan-400 text-2xl font-bold text-white shadow-lg shadow-violet-950/50">S</div>
    <h1 className="mt-5 text-2xl font-semibold text-white">
      {firstRun ? "Set up StudyOS" : register ? "Create your account" : "Welcome back"}
    </h1>
    <p className="mt-2 text-sm leading-6 text-slate-400">
      {firstRun
        ? "Create the owner account. You'll get the study workspace and AI assistant; friends who join later get chat."
        : register ? "Join to add friends and chat." : "Sign in to your StudyOS."}
    </p>

    <form action={action} className="mt-6 space-y-4">
      <input type="hidden" name="mode" value={mode} />
      <label className="block text-sm font-medium text-slate-200">Username
        <input name="username" required autoComplete={register ? "username" : "username"} autoCapitalize="none" autoCorrect="off" spellCheck={false} placeholder="moksh" className={field} />
      </label>
      {register && <label className="block text-sm font-medium text-slate-200">Your name <span className="font-normal text-slate-500">(friends see this)</span>
        <input name="displayName" autoComplete="name" placeholder="Moksh" className={field} />
      </label>}
      <label className="block text-sm font-medium text-slate-200">Password
        <div className="relative">
          <input name="password" required minLength={register ? 8 : undefined} type={showPassword ? "text" : "password"} autoComplete={register ? "new-password" : "current-password"} className={`${field} pr-12`} />
          <button type="button" onClick={() => setShowPassword((value) => !value)} aria-label={showPassword ? "Hide password" : "Show password"} className="absolute right-2 top-1/2 mt-0.5 -translate-y-1/2 rounded-lg p-2 text-slate-400 hover:text-white">{showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}</button>
        </div>
      </label>
      {register && firstRun && needsSetupCode && <label className="block text-sm font-medium text-slate-200"><span className="inline-flex items-center gap-1.5"><KeyRound className="h-4 w-4 text-amber-300" /> Setup code</span>
        <input name="setupCode" required autoCapitalize="none" autoCorrect="off" spellCheck={false} placeholder="From your server's environment settings" className={field} />
        <span className="mt-1 block text-xs font-normal text-slate-500">Find STUDYOS_SETUP_CODE in your hosting dashboard. It stops strangers from claiming your server.</span>
      </label>}
      {state.error && <p role="alert" className="rounded-xl border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-sm text-amber-100">{state.error}</p>}
      <button type="submit" disabled={pending} className="w-full rounded-xl bg-gradient-to-r from-violet-500 to-indigo-500 px-4 py-3.5 text-base font-semibold text-white shadow-lg shadow-violet-950/40 hover:brightness-110 disabled:opacity-60">
        {pending ? "One moment…" : firstRun ? "Create owner account" : register ? "Create account" : "Sign in"}
      </button>
    </form>
    {!firstRun && <button type="button" onClick={() => setMode(register ? "signin" : "register")} className="mt-4 w-full text-center text-sm text-violet-300 hover:text-violet-200">
      {register ? "I already have an account" : "New here? Create an account"}
    </button>}
  </div>;
}
