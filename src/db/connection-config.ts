import fs from 'node:fs';
import type { ConnectionOptions } from 'node:tls';

export type SqlSslMode = 'auto' | 'proxy-socket' | 'verify-full';

export const DEFAULT_SQL_POOL_MAX = 5;
export const MAX_ALLOWED_SQL_POOL_MAX = 20;
export const DEFAULT_IDLE_TIMEOUT_MS = 30_000;
export const DEFAULT_CONNECTION_TIMEOUT_MS = 15_000;

export function isUnixSocketHost(host: string): boolean {
  return host.trim().startsWith('/');
}

export function parseSqlPoolMax(rawValue: string | undefined): number {
  if (rawValue === undefined || rawValue.trim() === '') {
    return DEFAULT_SQL_POOL_MAX;
  }

  const trimmed = rawValue.trim();
  if (!/^\d+$/.test(trimmed)) {
    throw new Error(
      `Invalid SQL_POOL_MAX value. Expected an integer between 1 and ${MAX_ALLOWED_SQL_POOL_MAX}.`
    );
  }

  const parsed = Number.parseInt(trimmed, 10);
  if (!Number.isInteger(parsed) || parsed < 1 || parsed > MAX_ALLOWED_SQL_POOL_MAX) {
    throw new Error(
      `Invalid SQL_POOL_MAX (${parsed}). Must be between 1 and ${MAX_ALLOWED_SQL_POOL_MAX} to prevent PostgreSQL connection exhaustion.`
    );
  }

  return parsed;
}

export function parseSqlSslMode(rawValue: string | undefined): SqlSslMode {
  if (rawValue === undefined || rawValue.trim() === '') {
    return 'auto';
  }
  const normalized = rawValue.trim().toLowerCase();
  if (normalized === 'auto' || normalized === 'proxy-socket' || normalized === 'verify-full') {
    return normalized;
  }
  throw new Error(
    `Unsupported SQL_SSL_MODE "${rawValue}". Allowed values: "auto", "proxy-socket", or "verify-full".`
  );
}

export function loadVerifiedCaCertificate(caPath: string | undefined): string {
  if (!caPath || caPath.trim() === '') {
    throw new Error(
      'TLS CA certificate required for TCP PostgreSQL connections. Set SQL_SSL_CA_PATH to the Cloud SQL Server CA PEM file.'
    );
  }

  const resolvedPath = caPath.trim();
  let pem: string;
  try {
    pem = fs.readFileSync(resolvedPath, 'utf8');
  } catch (err: any) {
    throw new Error(
      `Unable to read PostgreSQL CA certificate at SQL_SSL_CA_PATH (${err?.code || 'READ_ERROR'}).`
    );
  }

  if (!pem.includes('-----BEGIN CERTIFICATE-----')) {
    throw new Error(
      'Invalid PostgreSQL CA certificate at SQL_SSL_CA_PATH: expected a valid PEM certificate.'
    );
  }

  return pem;
}

export function resolveSslConfig(params: {
  host: string;
  sslModeRaw?: string;
  sslCaPath?: string;
}): false | ConnectionOptions {
  const host = params.host.trim();
  const isSocket = isUnixSocketHost(host);
  const sslMode = parseSqlSslMode(params.sslModeRaw);

  if (sslMode === 'proxy-socket') {
    if (!isSocket) {
      throw new Error(
        'SQL_SSL_MODE="proxy-socket" requires SQL_HOST to be a Unix domain socket path (starting with "/").'
      );
    }
    // Cloud SQL Auth Proxy terminates mTLS/IAM encryption at the proxy boundary;
    // the local Unix socket hop must not initiate a PostgreSQL SSL handshake.
    return false;
  }

  if (sslMode === 'verify-full') {
    if (isSocket) {
      throw new Error(
        'SQL_SSL_MODE="verify-full" applies to TCP hosts only. Use "auto" or "proxy-socket" for Cloud SQL Auth Proxy Unix sockets.'
      );
    }
    const ca = loadVerifiedCaCertificate(params.sslCaPath);
    return {
      ca,
      rejectUnauthorized: true,
    };
  }

  // sslMode === 'auto'
  if (isSocket) {
    return false;
  }

  const ca = loadVerifiedCaCertificate(params.sslCaPath);
  return {
    ca,
    rejectUnauthorized: true,
  };
}
