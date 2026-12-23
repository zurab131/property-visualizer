import "server-only";
import { photoIssues, type PhotoIssue } from "@/config/generation";
import { geminiJson } from "./gemini-client";
import { photoQuality } from "./image-metrics";
import type { RoomAnalysis, VisionProvider } from "./types";

const schema = {
  type: "OBJECT",
  properties: {
    roomType: {
      type: "STRING",
      enum: ["living", "bedroom", "kitchen", "bathroom", "hallway", "balcony", "other"],
    },
    stage: { type: "STRING", enum: ["bare_shell", "white_box", "pre_finish", "finished", "unknown"] },
    isRoomInterior: { type: "BOOLEAN" },
    windows: { type: "INTEGER" },
    doors: { type: "INTEGER" },
  },
  required: ["roomType", "stage", "isRoomInterior", "windows", "doors"],
};

const instruction =
  "You look at one photo of an apartment under construction or renovation. Classify the room type and " +
  "its current finish stage (bare_shell: raw concrete/brick; white_box: plastered white walls, screed floor; " +
  "pre_finish: ready for finishing with wiring; finished: furnished or fully finished). Count visible windows " +
  "and doors. isRoomInterior is false for exteriors, documents, plans or close-ups of objects.";

export const geminiVision: VisionProvider = {
  name: "gemini",
  paid: true,
  async analyzeRoom(image) {
    const { data, costUsd, model } = await geminiJson<{
      roomType?: string;
      stage?: RoomAnalysis["stage"];
      isRoomInterior?: boolean;
      windows?: number;
      doors?: number;
    }>(image, instruction, schema);
    const issues: PhotoIssue[] = await photoQuality(image);
    if (data.isRoomInterior === false) issues.push("not_a_room");
    return {
      analysis: {
        roomType: data.roomType ?? "unknown",
        stage: data.stage ?? "unknown",
        issues: issues.filter((i) => photoIssues.includes(i)),
        windows: data.windows,
        doors: data.doors,
      },
      provider: "gemini",
      model,
      costUsd,
    };
  },
};
