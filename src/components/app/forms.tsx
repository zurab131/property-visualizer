"use client";

import { useLocale, useTranslations } from "next-intl";
import { useActionState, useEffect, useRef } from "react";
import {
  acceptInvitationAction,
  createOrganizationAction,
  createProjectAction,
  inviteMemberAction,
  type ActionState,
} from "@/app/[locale]/app/actions";
import { Button } from "@/components/ui/button";
import { Alert, Field, Input, Select } from "@/components/ui/field";

export function ActionError({ state }: { state: ActionState }) {
  const t = useTranslations();
  if (!state?.error) return null;
  return (
    <Alert>
      {state.error === "forbidden"
        ? t("app.errors.forbidden")
        : state.error === "seats"
          ? t("app.errors.seats")
          : t("auth.errors.generic")}
    </Alert>
  );
}

export function LocaleInput() {
  return <input type="hidden" name="locale" value={useLocale()} />;
}

export function CreateOrganizationForm({
  countries,
  currencies,
  defaultCountry,
}: {
  countries: { code: string; name: string }[];
  currencies: readonly string[];
  defaultCountry: string;
}) {
  const t = useTranslations("app.createOrg");
  const [state, action, pending] = useActionState(createOrganizationAction, undefined);
  return (
    <form action={action} className="flex flex-col gap-4">
      <LocaleInput />
      <Field label={t("name")}>
        <Input name="name" required maxLength={120} />
      </Field>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label={t("country")}>
          <Select name="country" defaultValue={defaultCountry}>
            {countries.map((c) => (
              <option key={c.code} value={c.code}>
                {c.name}
              </option>
            ))}
          </Select>
        </Field>
        <Field label={t("currency")}>
          <Select name="billingCurrency" defaultValue={currencies[0]}>
            {currencies.map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </Select>
        </Field>
      </div>
      <ActionError state={state} />
      <Button type="submit" disabled={pending}>
        {t("submit")}
      </Button>
    </form>
  );
}

export function CreateProjectForm() {
  const t = useTranslations("app.projects");
  const [state, action, pending] = useActionState(createProjectAction, undefined);
  return (
    <form action={action} className="flex flex-col gap-3 sm:flex-row sm:items-end">
      <LocaleInput />
      <div className="flex-1">
        <Field label={t("name")}>
          <Input name="name" required maxLength={120} />
        </Field>
      </div>
      <Field label={t("kind")}>
        <Select name="kind" defaultValue="development">
          <option value="development">{t("kinds.development")}</option>
          <option value="single">{t("kinds.single")}</option>
        </Select>
      </Field>
      <Button type="submit" disabled={pending}>
        {t("create")}
      </Button>
      <ActionError state={state} />
    </form>
  );
}

export function InviteForm({ roles }: { roles: { value: string; label: string }[] }) {
  const t = useTranslations("team.invite");
  const [state, action, pending] = useActionState(inviteMemberAction, undefined);
  const ref = useRef<HTMLFormElement>(null);
  useEffect(() => {
    if (state?.ok) ref.current?.reset();
  }, [state]);
  return (
    <form ref={ref} action={action} className="flex flex-col gap-4">
      <LocaleInput />
      <div className="grid gap-4 sm:grid-cols-[1fr_200px]">
        <Field label={t("email")}>
          <Input name="email" type="email" required />
        </Field>
        <Field label={t("role")}>
          <Select name="role" defaultValue="editor">
            {roles.map((r) => (
              <option key={r.value} value={r.value}>
                {r.label}
              </option>
            ))}
          </Select>
        </Field>
      </div>
      {state?.ok && <Alert tone="success">{t("sent", { email: state.ok })}</Alert>}
      <ActionError state={state} />
      <Button type="submit" disabled={pending} className="self-start">
        {t("submit")}
      </Button>
    </form>
  );
}

export function AcceptInvitationForm({ invitationId }: { invitationId: string }) {
  const t = useTranslations("invite");
  const [state, action, pending] = useActionState(acceptInvitationAction, undefined);
  return (
    <form action={action} className="flex flex-col gap-4">
      <LocaleInput />
      <input type="hidden" name="invitationId" value={invitationId} />
      <ActionError state={state} />
      <Button type="submit" disabled={pending}>
        {t("accept")}
      </Button>
    </form>
  );
}
