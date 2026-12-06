import fs from "node:fs";
import os from "node:os";
import path from "node:path";

export interface PairedDeviceRecord {
  deviceId: string;
  relayUrl: string;
  agentSecret: string;
  tokenId?: string;
  /** Bearer token pasted into Grok. Kept only in this owner-only file; never listed or logged. */
  grokToken?: string;
  createdAt: string;
  expiresAt?: string;
  revokedAt?: string;
}

export interface PublicPairedDeviceView {
  deviceId: string;
  relayUrl: string;
  tokenId?: string;
  createdAt: string;
  expiresAt?: string;
  revoked: boolean;
}

export interface DeviceStoreData {
  schemaVersion: "scale-one-lab-mcp.devices.v1";
  devices: PairedDeviceRecord[];
}

export interface DeviceStoreOptions {
  storePath?: string;
  environment?: NodeJS.ProcessEnv;
  platform?: NodeJS.Platform;
  homeDir?: string;
}

export function resolveDeviceStorePath(
  environment: NodeJS.ProcessEnv = process.env,
  platform: NodeJS.Platform = process.platform,
  homeDir: string = os.homedir(),
): string {
  if (environment.SCALEONELAB_DEVICES_PATH) {
    return path.resolve(environment.SCALEONELAB_DEVICES_PATH);
  }
  if (platform === "win32" && environment.LOCALAPPDATA) {
    return path.win32.join(environment.LOCALAPPDATA, "ScaleOneLab", "devices.json");
  }
  return path.join(homeDir, ".scaleonelab", "devices.json");
}

export function loadDeviceStore(options: DeviceStoreOptions = {}): DeviceStoreData {
  const filePath = options.storePath ?? resolveDeviceStorePath(options.environment, options.platform, options.homeDir);
  if (!fs.existsSync(filePath)) {
    return { schemaVersion: "scale-one-lab-mcp.devices.v1", devices: [] };
  }
  try {
    const parsed = JSON.parse(fs.readFileSync(filePath, "utf8")) as Partial<DeviceStoreData>;
    const devices = Array.isArray(parsed.devices) ? parsed.devices : [];
    return { schemaVersion: "scale-one-lab-mcp.devices.v1", devices };
  } catch {
    return { schemaVersion: "scale-one-lab-mcp.devices.v1", devices: [] };
  }
}

function writeDeviceStore(data: DeviceStoreData, options: DeviceStoreOptions = {}): void {
  const filePath = options.storePath ?? resolveDeviceStorePath(options.environment, options.platform, options.homeDir);
  const dir = path.dirname(filePath);
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  fs.writeFileSync(filePath, `${JSON.stringify(data, null, 2)}\n`, { encoding: "utf8", mode: 0o600 });
  if (process.platform !== "win32") {
    try {
      fs.chmodSync(dir, 0o700);
      fs.chmodSync(filePath, 0o600);
    } catch {
      // Best-effort POSIX permission hardening
    }
  }
}

export function savePairedDevice(record: PairedDeviceRecord, options: DeviceStoreOptions = {}): void {
  const store = loadDeviceStore(options);
  const next = store.devices.filter((item) => item.deviceId !== record.deviceId);
  next.push(record);
  writeDeviceStore({ schemaVersion: "scale-one-lab-mcp.devices.v1", devices: next }, options);
}

export function listPairedDevices(options: DeviceStoreOptions = {}): PublicPairedDeviceView[] {
  return loadDeviceStore(options).devices.map((record) => ({
    deviceId: record.deviceId,
    relayUrl: record.relayUrl,
    ...(record.tokenId ? { tokenId: record.tokenId } : {}),
    createdAt: record.createdAt,
    ...(record.expiresAt ? { expiresAt: record.expiresAt } : {}),
    revoked: Boolean(record.revokedAt),
  }));
}

export function findStoredDevice(deviceId: string, options: DeviceStoreOptions = {}): PairedDeviceRecord | null {
  return loadDeviceStore(options).devices.find((item) => item.deviceId === deviceId) ?? null;
}

export function revokeLocalDevice(
  deviceId: string,
  options: DeviceStoreOptions = {},
  revokedAt = new Date().toISOString(),
): PublicPairedDeviceView | null {
  const store = loadDeviceStore(options);
  const index = store.devices.findIndex((item) => item.deviceId === deviceId);
  if (index < 0) return null;
  const { grokToken: _droppedToken, ...rest } = store.devices[index];
  store.devices[index] = {
    ...rest,
    revokedAt,
  };
  writeDeviceStore(store, options);
  const updated = store.devices[index];
  return {
    deviceId: updated.deviceId,
    relayUrl: updated.relayUrl,
    ...(updated.tokenId ? { tokenId: updated.tokenId } : {}),
    createdAt: updated.createdAt,
    ...(updated.expiresAt ? { expiresAt: updated.expiresAt } : {}),
    revoked: true,
  };
}
