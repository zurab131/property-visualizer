/**
 * Image-editing models we can call through fal.ai, with our cost model.
 * Prices checked 2026-12-22 (fal model pages / search; verify with
 * https://api.fal.ai/v1/models/pricing?endpoint_id=... before the benchmark). fal does not return
 * the cost of a call, so the cost log stores this estimate.
 */
export interface EditModel {
  id: string;
  label: string;
  /** One request can return several images */
  multiImage: boolean;
  cost(input: { variants: number; hd: boolean; inputMegapixels: number }): number;
}

const perImage =
  (usd: number) =>
  ({ variants }: { variants: number }) =>
    usd * variants;

export const editModels: EditModel[] = [
  {
    id: "fal-ai/nano-banana-2/edit",
    label: "Nano Banana 2 (Gemini image)",
    multiImage: true,
    cost: perImage(0.08),
  },
  {
    id: "fal-ai/nano-banana-pro/edit",
    label: "Nano Banana Pro",
    multiImage: true,
    cost: perImage(0.15),
  },
  {
    id: "fal-ai/flux-2-pro/edit",
    label: "FLUX.2 [pro] edit",
    multiImage: false,
    // $0.03 for the first output megapixel, $0.015 for each further megapixel of input and output.
    cost: ({ variants, hd, inputMegapixels }) => {
      const outputMp = hd ? 4 : 1;
      return variants * (0.03 + 0.015 * (outputMp - 1) + 0.015 * Math.ceil(inputMegapixels));
    },
  },
];

export const DEFAULT_EDIT_MODEL = "fal-ai/nano-banana-2/edit";

export function editModel(id: string) {
  return editModels.find((m) => m.id === id);
}

/** Megapixels of the image we send (sources are downscaled to this long side first). */
export const EDIT_INPUT_LONG_SIDE = 1600;
