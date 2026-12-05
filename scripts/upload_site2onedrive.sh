#!/usr/bin/env bash
set -euo pipefail

# Upload selected site files to the OneDrive copy of this repo (copy only, never deletes).
#
# Which files:
#   - the files changed in a git range (default: commits not yet on origin/main), plus
#   - any extra paths given as arguments (for example git-ignored PDFs under pdf/).
# OneDrive files that would be overwritten are first backed up locally, and the upload
# is checked by content hash afterwards. Files deleted in the range are reported, not deleted.
#
# Usage:
#   scripts/upload_site2onedrive.sh [options] [path ...] [-- extra rclone args]
# Options:
#   -r, --range REV    git range or single commit (default: origin/main..HEAD)
#   --no-range         upload only the paths given as arguments
#   -n, --dry-run      show what would be copied, change nothing
#   --no-backup        skip the backup of OneDrive files that get overwritten
#   -h, --help         show this help
# Examples:
#   scripts/upload_site2onedrive.sh --dry-run pdf/portfolio.pdf
#   scripts/upload_site2onedrive.sh -r b1a4012 pdf/portfolio.pdf
#   scripts/upload_site2onedrive.sh --no-range portfolio.html
#
# Override with environment variables: RCLONE_REMOTE, RCLONE_REMOTE_PATH,
# BACKUP_ROOT, UPLOAD_LOG_FILE.
SCRIPT_DIR="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)"
SITE_DIR="$(cd -- "${SCRIPT_DIR}/.." && pwd)"
RCLONE_REMOTE="${RCLONE_REMOTE:-onedrive_remote}"
RCLONE_REMOTE_PATH="${RCLONE_REMOTE_PATH:-Dokumente/devworkspace/jobseeker-agent/alfredowh.github.io}"
BACKUP_ROOT="${BACKUP_ROOT:-${XDG_CACHE_HOME:-${HOME}/.cache}/site-onedrive-backup}"
UPLOAD_LOG_FILE="${UPLOAD_LOG_FILE:-${XDG_CONFIG_HOME:-${HOME}/.config}/rclone/log.txt}"
DEST="${RCLONE_REMOTE}:${RCLONE_REMOTE_PATH}"

range="origin/main..HEAD"
use_range=1
dry_run=0
backup=1
paths=()
rclone_args=()

usage() { sed -n '4,26p' "${BASH_SOURCE[0]}" | sed 's/^# \{0,1\}//'; }

while [[ $# -gt 0 ]]; do
	case "$1" in
	-r | --range) range="$2"; shift 2 ;;
	--no-range) use_range=0; shift ;;
	-n | --dry-run) dry_run=1; shift ;;
	--no-backup) backup=0; shift ;;
	-h | --help) usage; exit 0 ;;
	--) shift; rclone_args=("$@"); break ;;
	-*) printf 'Unknown option: %s (see --help)\n' "$1" >&2; exit 2 ;;
	*) paths+=("$1"); shift ;;
	esac
done

command -v rclone >/dev/null || { echo "rclone was not found." >&2; exit 1; }
cd -- "${SITE_DIR}"
mkdir -p -- "$(dirname -- "${UPLOAD_LOG_FILE}")"

FILE_LIST="$(mktemp)"
trap 'rm -f -- "${FILE_LIST}"' EXIT

{
	if [[ ${use_range} -eq 1 ]]; then
		if [[ "${range}" == *..* ]]; then
			git diff --name-only --diff-filter=d "${range}"
			deleted="$(git diff --name-only --diff-filter=D "${range}")"
		else
			git show --name-only --diff-filter=d --format= "${range}"
			deleted="$(git show --name-only --diff-filter=D --format= "${range}")"
		fi
		[[ -z "${deleted}" ]] || printf 'Deleted in %s, left untouched on OneDrive:\n%s\n' \
			"${range}" "${deleted}" >&2
	fi
	for p in "${paths[@]}"; do
		[[ -f "${p}" ]] || { printf 'Not a file: %s\n' "${p}" >&2; exit 1; }
		# Store paths relative to the site root, as rclone --files-from expects.
		realpath --relative-to="${SITE_DIR}" -- "${p}"
	done
} | awk 'NF && !seen[$0]++' >"${FILE_LIST}"

if [[ ! -s "${FILE_LIST}" ]]; then
	echo "Nothing to upload (empty range and no paths given)." >&2
	exit 0
fi

printf 'Uploading %s file(s) to %s:\n' "$(wc -l <"${FILE_LIST}")" "${DEST}" >&2
sed 's/^/  /' "${FILE_LIST}" >&2

if [[ ${dry_run} -eq 1 ]]; then
	rclone copy --dry-run --files-from "${FILE_LIST}" "${SITE_DIR}" "${DEST}" "${rclone_args[@]}"
	exit 0
fi

if [[ ${backup} -eq 1 ]]; then
	# Back up only OneDrive files whose content differs from the local file (hash compare).
	DIFFER_LIST="$(mktemp)"
	trap 'rm -f -- "${FILE_LIST}" "${DIFFER_LIST}"' EXIT
	rclone check --one-way --files-from "${FILE_LIST}" --differ "${DIFFER_LIST}" \
		--log-level ERROR "${SITE_DIR}" "${DEST}" 2>/dev/null || true
	if [[ -s "${DIFFER_LIST}" ]]; then
		backup_dir="${BACKUP_ROOT}/$(date +%Y%m%d_%H%M%S)"
		rclone copy --files-from "${DIFFER_LIST}" "${DEST}" "${backup_dir}"
		printf 'Backed up %s OneDrive file(s) that get overwritten to %s\n' \
			"$(wc -l <"${DIFFER_LIST}")" "${backup_dir}" >&2
	else
		echo "No OneDrive file with different content gets overwritten; no backup needed." >&2
	fi
fi

rclone --log-level NOTICE --log-file "${UPLOAD_LOG_FILE}" --stats 2s --progress \
	--stats-file-name-length 0 --transfers 8 --checkers 8 --retries 1 \
	copy --copy-links --files-from "${FILE_LIST}" "${SITE_DIR}" "${DEST}" "${rclone_args[@]}"

if rclone check --one-way --files-from "${FILE_LIST}" --log-level ERROR "${SITE_DIR}" "${DEST}"; then
	printf 'Verified: all %s file(s) on OneDrive match the local content.\n' "$(wc -l <"${FILE_LIST}")" >&2
else
	echo "Verification FAILED: some OneDrive files differ from the local ones (see above)." >&2
	exit 1
fi
