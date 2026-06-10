# summary

Check on (or wait for) a background deltamanifest scan started with --async.

# description

Reads the status of a background scan dispatched by `sf deltamanifest generate --async`. If the job is still running, use --wait to block until it finishes (or the timeout elapses). Once complete, the manifest is already written to disk and this command reports the totals and the retrieve command.

# examples

- Check a job once and print its current state:

  <%= config.bin %> <%= command.id %> --job-id 3f2b9c1a-7e5d-4a91-bc34-2d6e8f0a1b2c

- Wait up to 10 minutes for it to finish:

  <%= config.bin %> <%= command.id %> -i 3f2b9c1a-7e5d-4a91-bc34-2d6e8f0a1b2c --wait 10

# flags.job-id.summary

The job id returned by `sf deltamanifest generate --async`.

# flags.job-dir.summary

Directory where background job state is stored (default: ~/.deltamanifest/jobs).

# flags.wait.summary

Number of minutes to wait for a running job to complete before reporting.

# spinner.waiting

Waiting for background scan to finish

# completed

Found %s component(s) across %s type(s). Manifest written to %s

# retrieve-hint

Retrieve them with: sf project retrieve start --manifest %s

# still-running

Job %s is still running. Re-run with --wait to block, or check again later. Job dir: %s

# failed

Background scan failed: %s

# warning.skipped

%s metadata type(s) could not be listed and were skipped:

# error.not-found

No job found with id %s. Expected status file at %s
