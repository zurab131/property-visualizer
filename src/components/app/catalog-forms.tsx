"use client";

import { useTranslations } from "next-intl";
import { useActionState, useEffect, useRef, type ReactNode } from "react";
import {
  createBuildingAction,
  createFloorsAction,
  createRoomAction,
  createUnitAction,
  type ActionState,
} from "@/app/[locale]/app/actions";
import { ActionError } from "@/components/app/forms";
import { Button } from "@/components/ui/button";
import { Field, Input, Select } from "@/components/ui/field";
import { roomTypes } from "@/config/uploads";

type Action = (state: ActionState, form: FormData) => Promise<ActionState>;

/** A small form that adds one catalog item, refreshes the page and clears itself. */
function InlineForm({
  action,
  hidden,
  submit,
  children,
  testId,
}: {
  action: Action;
  hidden: Record<string, string>;
  submit: string;
  children: ReactNode;
  testId?: string;
}) {
  const [state, run, pending] = useActionState(action, undefined);
  const ref = useRef<HTMLFormElement>(null);
  useEffect(() => {
    if (state?.ok) ref.current?.reset();
  }, [state]);
  return (
    <form ref={ref} action={run} className="flex flex-wrap items-end gap-3" data-testid={testId}>
      {Object.entries(hidden).map(([name, value]) => (
        <input key={name} type="hidden" name={name} value={value} />
      ))}
      {children}
      <Button type="submit" variant="outline" size="sm" disabled={pending}>
        {submit}
      </Button>
      <div className="basis-full empty:hidden">
        <ActionError state={state} />
      </div>
    </form>
  );
}

export function AddBuildingForm({ projectId }: { projectId: string }) {
  const t = useTranslations("catalog");
  return (
    <InlineForm
      action={createBuildingAction}
      hidden={{ projectId }}
      submit={t("addBuilding")}
      testId="add-building"
    >
      <div className="min-w-48 flex-1">
        <Field label={t("buildingName")}>
          <Input name="name" required maxLength={120} />
        </Field>
      </div>
    </InlineForm>
  );
}

export function AddFloorsForm({ buildingId }: { buildingId: string }) {
  const t = useTranslations("catalog");
  return (
    <InlineForm
      action={createFloorsAction}
      hidden={{ buildingId }}
      submit={t("addFloors")}
      testId="add-floors"
    >
      <div className="w-20">
        <Field label={t("from")}>
          <Input name="from" type="number" required min={-10} max={200} defaultValue={1} />
        </Field>
      </div>
      <div className="w-20">
        <Field label={t("to")}>
          <Input name="to" type="number" required min={-10} max={200} />
        </Field>
      </div>
    </InlineForm>
  );
}

export function AddUnitForm({ floorId }: { floorId: string }) {
  const t = useTranslations("catalog");
  return (
    <InlineForm action={createUnitAction} hidden={{ floorId }} submit={t("addUnit")}>
      <div className="w-28">
        <Input
          name="name"
          required
          maxLength={40}
          placeholder={t("unitName")}
          aria-label={t("unitName")}
          className="h-8"
        />
      </div>
    </InlineForm>
  );
}

export function AddRoomForm({ unitId }: { unitId: string }) {
  const t = useTranslations("workspace");
  return (
    <InlineForm action={createRoomAction} hidden={{ unitId }} submit={t("addRoom")} testId="add-room">
      <div className="min-w-32 flex-1">
        <Field label={t("roomName")}>
          <Input name="name" required maxLength={60} className="h-9" />
        </Field>
      </div>
      <Field label={t("roomType")}>
        <Select name="type" defaultValue="living" className="h-9">
          {roomTypes.map((type) => (
            <option key={type} value={type}>
              {t(`roomTypes.${type}`)}
            </option>
          ))}
        </Select>
      </Field>
    </InlineForm>
  );
}
