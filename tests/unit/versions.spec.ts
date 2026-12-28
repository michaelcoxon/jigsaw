import { expect, test } from '@playwright/test'
import { latestVersion, migrate, NewerVersionError, type Migration } from '../../src/core/versions'

const migrations: Migration[] = [
  ({ name, ...rest }) => ({ ...rest, title: name }),
  (data) => ({ ...data, title: `${data.title}!` }),
]

test('data runs through every migration after its own version, in order', () => {
  expect(latestVersion(migrations)).toBe(3)
  expect(migrate({ name: 'Lake' }, 1, migrations)).toEqual({ title: 'Lake!' })
  expect(migrate({ title: 'Lake' }, 2, migrations)).toEqual({ title: 'Lake!' })
  expect(migrate({ title: 'Lake' }, 3, migrations)).toEqual({ title: 'Lake' })
})

test('versions that are newer or make no sense are refused', () => {
  expect(() => migrate({}, 4, migrations)).toThrow(NewerVersionError)
  for (const version of [0, 1.5, '1', null]) expect(() => migrate({}, version, migrations)).toThrow('Not a version')
})
