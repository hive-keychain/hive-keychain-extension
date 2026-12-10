import fs from 'fs';
import path from 'path';

const repoRoot = path.resolve(__dirname, '../../..');

const manifestPaths = [
  'manifests/chromium/manifest.json',
  'manifests/chromium-beta/manifest.json',
  'manifests/firefox/manifest.json',
];

const absentPermissions = ['webNavigation', 'history', 'tabs'];

const permissionFields = [
  'permissions',
  'optional_permissions',
  'host_permissions',
  'optional_host_permissions',
] as const;

type ManifestPermissionFields = Partial<
  Record<(typeof permissionFields)[number], string[]>
>;

const collectDeclaredPermissions = (
  manifest: ManifestPermissionFields,
): string[] =>
  permissionFields.flatMap((field) => manifest[field] ?? []);

describe('browsing history permissions', () => {
  it.each(manifestPaths)(
    'omits webNavigation, history, and tabs from %s',
    (manifestPath) => {
      const manifest = JSON.parse(
        fs.readFileSync(path.join(repoRoot, manifestPath), 'utf8'),
      ) as ManifestPermissionFields;
      const permissions = collectDeclaredPermissions(manifest);

      for (const permission of absentPermissions) {
        expect(permissions).not.toContain(permission);
      }
    },
  );
});
