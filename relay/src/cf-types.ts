export interface RelayStorage {
  get<T = unknown>(key: string): Promise<T | undefined>;
  put<T = unknown>(key: string, value: T): Promise<void>;
  delete(key: string): Promise<boolean>;
  list<T = unknown>(options?: { prefix?: string }): Promise<Map<string, T>>;
}

export interface RelayDurableObjectState {
  storage: RelayStorage;
  id?: { toString(): string };
  blockConcurrencyWhile?<T>(callback: () => Promise<T>): Promise<T>;
}

export interface RelayDurableObjectStub {
  fetch(input: Request | string, init?: RequestInit): Promise<Response>;
}

export interface RelayDurableObjectNamespace {
  idFromName(name: string): unknown;
  get(id: unknown): RelayDurableObjectStub;
}

export interface RelayWebSocket {
  accept(): void;
  send(data: string): void;
  close(code?: number, reason?: string): void;
  addEventListener(event: "message" | "close" | "error", listener: (ev: any) => void): void;
  removeEventListener?(event: "message" | "close" | "error", listener: (ev: any) => void): void;
}

export interface RelayEnv {
  PAIRING_DIRECTORY: RelayDurableObjectNamespace;
  DEVICE_BRIDGE: RelayDurableObjectNamespace;
  RELAY_ALLOWED_HOSTS?: string;
  RELAY_ALLOWED_ORIGINS?: string;
  RELAY_PUBLIC_URL?: string;
  /** Optional team invite key. When set, a PC must pass it to pair (`connect --pair --key`). */
  RELAY_ENROLL_KEY?: string;
  TOKEN_TTL_SECONDS?: string;
  PAIR_TTL_SECONDS?: string;
  [key: string]: unknown;
}
