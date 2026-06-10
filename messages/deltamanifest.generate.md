# summary

Generate a package.xml manifest of components changed in a target org within the last N hours.

# description

Scans a target org for every metadata component modified within a look-back window and writes a Metadata API package.xml you can feed straight into `sf project retrieve start --manifest`.

This is built for orgs WITHOUT source tracking (sandboxes, production), where the change list is otherwise painful to assemble. It enumerates all metadata types via the Metadata API describe call (including child types such as CustomField, ListView, and ValidationRule), lists each type's components, and keeps those whose lastModifiedDate falls inside the window.

By default, managed/namespaced components are excluded. Use --metadata to restrict the scan to specific types, or --exclude-metadata to skip noisy ones.

# examples

- Generate a manifest of everything changed in the last 24 hours (default) in your default org:

  <%= config.bin %> <%= command.id %> --target-org myOrg

- Look back 2 days (48 hours) and write to a custom path:

  <%= config.bin %> <%= command.id %> --target-org myOrg --hours 48 --output-file manifest/delta.xml

- Only Apex and Flow changes by a specific developer:

  <%= config.bin %> <%= command.id %> -o myOrg -m ApexClass -m Flow --modified-by "Jane Developer"

- Everything changed in the last 12 hours except profiles and permission sets:

  <%= config.bin %> <%= command.id %> -o myOrg -t 12 -x Profile -x PermissionSet

# flags.hours.summary

Number of hours to look back when selecting changed components.

# flags.output-file.summary

Path to write the generated package.xml (parent directories are created).

# flags.metadata.summary

Restrict the scan to these metadata type names (repeatable). Defaults to all types.

# flags.exclude-metadata.summary

Metadata type names to skip (repeatable), e.g. Profile, PermissionSet.

# flags.modified-by.summary

Keep only components whose last-modified-by name matches this value (case-insensitive).

# flags.include-managed.summary

Include managed/namespaced components (excluded by default).

# flags.concurrency.summary

Maximum number of concurrent listMetadata calls (1-15, default 5). Raise to speed up large orgs; lower if you hit API rate limits.

# flags.async.summary

Run the scan in a detached background process and return a job id immediately; check results later with `sf deltamanifest resume`.

# flags.job-dir.summary

Directory under which background job state is stored (default: ~/.deltamanifest/jobs).

# error.no-username

Could not resolve a username for the target org.

# async.started

Started background scan (last %s hour(s) on %s).
Job id: %s

# async.resume-hint

Check progress with: sf deltamanifest resume --job-id %s --wait 10

# spinner.scanning

Scanning org for changes in the last %s hour(s) on %s

# spinner.progress

Listing metadata types (%s/%s)

# success

Found %s component(s) across %s type(s). Wrote manifest to %s

# retrieve-hint

Retrieve them with: sf project retrieve start --manifest %s

# warning.skipped

%s metadata type(s) could not be listed and were skipped:

# warning.empty

No components were modified in the last %s hour(s). The manifest is empty.
