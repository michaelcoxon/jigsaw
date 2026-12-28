type Data = Record<string, unknown>

/** Turns data in one version of a format into the next version. */
export type Migration = (data: Data) => Data

/** The data was saved by a newer version of the app than this one. */
export class NewerVersionError extends Error {}

/** Another tab, running an older version of the app, is keeping stored data from being upgraded. */
export class BlockedUpgradeError extends Error {}

/** Formats start at version 1, and each migration adds one. */
export const latestVersion = (migrations: readonly unknown[]) => migrations.length + 1

/**
 * Brings data up to the latest version. The first migration takes version 1 to 2, and so on.
 * Once released, a migration must not be changed or removed, only followed by another.
 */
export function migrate(data: Data, version: unknown, migrations: readonly Migration[]): Data {
  if (typeof version !== 'number' || !Number.isInteger(version) || version < 1) throw new Error('Not a version')
  if (version > latestVersion(migrations)) throw new NewerVersionError('Saved by a newer version of the app')
  return migrations.slice(version - 1).reduce((result, step) => step(result), data)
}
