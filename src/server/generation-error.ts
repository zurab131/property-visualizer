export class GenerationError extends Error {
  constructor(public readonly code: "not_found" | "not_ready" | "unknown_style") {
    super(code);
  }
}
