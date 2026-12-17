import { zodResolver } from "@hookform/resolvers/zod";
import { useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { useForm } from "react-hook-form";
import { Link, Navigate, useLocation, useNavigate } from "react-router";
import { LoginInput, RegisterInput } from "@tessera/shared";
import { Wordmark } from "@/components/layout";
import { Button } from "@/components/ui/button";
import { FieldError, Input } from "@/components/ui/input";
import { api, ApiError } from "@/lib/api";
import { keys, useMe } from "@/lib/queries";

function AuthShell({ children, footer }: { children: React.ReactNode; footer: React.ReactNode }) {
  return (
    <div className="flex min-h-screen flex-col items-center justify-center px-4 py-10">
      <div className="w-full max-w-sm border-neutral-300 px-10 py-10 sm:border dark:border-neutral-800">
        <h1 className="mb-8 text-center">
          <Wordmark className="text-5xl" />
        </h1>
        {children}
      </div>
      <div className="mt-3 w-full max-w-sm border-neutral-300 py-5 text-center text-sm sm:border dark:border-neutral-800">
        {footer}
      </div>
    </div>
  );
}

export function LoginPage() {
  const { data: me } = useMe();
  const qc = useQueryClient();
  const navigate = useNavigate();
  const from = (useLocation().state as { from?: string } | null)?.from ?? "/";
  const [error, setError] = useState<string>();
  const form = useForm<LoginInput>({ resolver: zodResolver(LoginInput) });
  if (me) return <Navigate to={from} replace />;

  const onSubmit = form.handleSubmit(async (values) => {
    try {
      qc.setQueryData(keys.me, await api.login(values));
      navigate(from, { replace: true });
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Something went wrong");
    }
  });

  return (
    <AuthShell
      footer={
        <>
          Don&apos;t have an account?{" "}
          <Link to="/register" className="font-semibold text-sky-500">
            Sign up
          </Link>
        </>
      }
    >
      <form onSubmit={onSubmit} className="flex flex-col gap-2" noValidate>
        <Input
          placeholder="Username or email"
          autoComplete="username"
          aria-label="Username or email"
          {...form.register("login")}
        />
        <Input
          type="password"
          placeholder="Password"
          autoComplete="current-password"
          aria-label="Password"
          {...form.register("password")}
        />
        <Button type="submit" disabled={form.formState.isSubmitting} className="mt-2">
          Log in
        </Button>
        <FieldError message={error} />
      </form>
    </AuthShell>
  );
}

export function RegisterPage() {
  const { data: me } = useMe();
  const qc = useQueryClient();
  const navigate = useNavigate();
  const form = useForm<RegisterInput>({ resolver: zodResolver(RegisterInput), mode: "onTouched" });
  const { errors, isSubmitting } = form.formState;
  if (me) return <Navigate to="/" replace />;

  const onSubmit = form.handleSubmit(async (values) => {
    try {
      qc.setQueryData(keys.me, await api.register(values));
      navigate("/", { replace: true });
    } catch (err) {
      if (err instanceof ApiError && err.status === 409) {
        const field =
          (err.details as { field?: "username" | "email" } | undefined)?.field ?? "username";
        form.setError(field, { message: err.message });
      } else {
        form.setError("root", {
          message: err instanceof Error ? err.message : "Something went wrong",
        });
      }
    }
  });

  return (
    <AuthShell
      footer={
        <>
          Have an account?{" "}
          <Link to="/login" className="font-semibold text-sky-500">
            Log in
          </Link>
        </>
      }
    >
      <p className="mb-5 text-center font-semibold text-neutral-500">
        Sign up to see photos and videos from your friends.
      </p>
      <form onSubmit={onSubmit} className="flex flex-col gap-2" noValidate>
        <div>
          <Input
            placeholder="Email"
            type="email"
            autoComplete="email"
            aria-label="Email"
            {...form.register("email")}
          />
          <FieldError message={errors.email?.message} />
        </div>
        <div>
          <Input
            placeholder="Full name (optional)"
            aria-label="Full name"
            {...form.register("displayName", { setValueAs: (v) => v || undefined })}
          />
          <FieldError message={errors.displayName?.message} />
        </div>
        <div>
          <Input
            placeholder="Username"
            autoComplete="username"
            aria-label="Username"
            {...form.register("username")}
          />
          <FieldError message={errors.username?.message} />
        </div>
        <div>
          <Input
            type="password"
            placeholder="Password"
            autoComplete="new-password"
            aria-label="Password"
            {...form.register("password")}
          />
          <FieldError message={errors.password?.message} />
        </div>
        <Button type="submit" disabled={isSubmitting} className="mt-2">
          Sign up
        </Button>
        <FieldError message={errors.root?.message} />
      </form>
    </AuthShell>
  );
}
