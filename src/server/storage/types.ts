export interface PresignedRequest {
  method: "PUT" | "GET";
  url: string;
  headers: Record<string, string>;
}

/** Object storage behind an adapter: local disk (dev, tests) or any S3-compatible service (R2, …). */
export interface StorageProvider {
  readonly name: string;
  presignPut(key: string, contentType: string, ttlSeconds?: number): Promise<PresignedRequest>;
  presignGet(key: string, ttlSeconds?: number, downloadName?: string): Promise<string>;
  put(key: string, body: Buffer, contentType: string): Promise<void>;
  get(key: string): Promise<Buffer>;
  /** Size in bytes, or null when the object does not exist. */
  head(key: string): Promise<number | null>;
  delete(keys: string[]): Promise<void>;
}
