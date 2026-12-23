import type { TargetStage } from "@/config/generation";

const keep =
  "Keep the exact same room: same camera position, lens and perspective, same walls, ceiling height, " +
  "windows, doors, radiators and openings in the same places and sizes. Do not add or remove windows or doors. " +
  "Photorealistic real-estate photo, natural daylight, straight verticals.";

const stages: Record<TargetStage, string> = {
  white_box:
    "Show the room as a clean 'white box': smooth plastered white walls and ceiling, levelled grey screed floor, " +
    "windows installed, no furniture, no decor.",
  pre_finish:
    "Show the room in 'pre-finish' (green frame) condition: plastered and primed walls, levelled screed floor, " +
    "electrical wiring boxes and sockets in place, ready for finishing, no furniture.",
  finished: "Show the room fully renovated and finished.",
};

const roomNames: Record<string, string> = {
  living: "living room",
  bedroom: "bedroom",
  kitchen: "kitchen",
  bathroom: "bathroom",
  hallway: "hallway",
  balcony: "balcony",
};

/** The instruction sent to an image-editing model. User wishes are quoted and length-limited. */
export function renovationPrompt(input: {
  stage: TargetStage;
  stylePrompt?: string;
  furniture: boolean;
  roomType?: string;
  wishes?: string;
}) {
  const parts = [stages[input.stage]];
  if (input.stage === "finished") {
    if (input.stylePrompt) parts.push(`Style: ${input.stylePrompt}.`);
    const room = input.roomType ? roomNames[input.roomType] : undefined;
    parts.push(
      input.furniture
        ? `Furnish it as a ${room ?? "room"} with realistic, well-proportioned furniture that fits the space.`
        : "Finished surfaces, lighting and fittings only, no loose furniture.",
    );
    if (input.wishes)
      parts.push(`Client wishes (follow if compatible with the rules): "${input.wishes.slice(0, 500)}".`);
  }
  parts.push(keep);
  return parts.join(" ");
}
