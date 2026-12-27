#!/usr/bin/env bash
set -euo pipefail
umask 077

fail_release() {
  echo "$1" >&2
  exit 1
}

action=${1:?expected publish or switch}
release=${2:?expected a release ID}
if ! [[ "$release" =~ ^[0-9a-f]{40}-[1-9][0-9]*-[1-9][0-9]*$ || ( "$action" == switch && "$release" == legacy ) ]]; then
  fail_release "Invalid release ID"
fi
[[ "$action" == switch || "$action" == publish ]] || fail_release "Unknown deployment action"
[[ "${ALIYUN_HOST:?}" =~ ^[A-Za-z0-9.:_-]+$ && "${ALIYUN_USER:?}" =~ ^[A-Za-z0-9._-]+$ ]] || fail_release "Invalid deployment host or user"
credentials=$(mktemp -d)
trap 'rm -f "$credentials/key" "$credentials/hosts" "$credentials/config"; rmdir "$credentials"' EXIT
printf '%s\n' "${ALIYUN_KEY:?}" > "$credentials/key"
printf '%s\n' "${ALIYUN_KNOWN_HOSTS:?}" > "$credentials/hosts"
cat > "$credentials/config" <<EOF
Host passpot
  HostName $ALIYUN_HOST
  HostKeyAlias passpot-origin
  UpdateHostKeys no
  User $ALIYUN_USER
  IdentityFile $credentials/key
  IdentitiesOnly yes
  BatchMode yes
  ConnectTimeout 15
  StrictHostKeyChecking yes
  UserKnownHostsFile $credentials/hosts
EOF
unset ALIYUN_KEY ALIYUN_KNOWN_HOSTS

remote_release() {
  ssh -F "$credentials/config" passpot python3 - "$@" < ops/releases.py
}

if [[ "$action" == switch ]]; then
  remote_release switch "$release"
  exit
fi

[[ "${SITE_DIGEST:?}" =~ ^[0-9a-f]{64}$ ]] || fail_release "Invalid site digest"
[[ "$(python3 ops/releases.py digest dist)" == "$SITE_DIGEST" ]] || fail_release "Downloaded artifact digest mismatch"
remote_release stage "$release"
rsync -r --chmod=D755,F644 -e "ssh -F $credentials/config" dist/ "passpot:/var/www/passpot-releases/.incoming-$release/"
# A push during the upload must leave the current release untouched.
[[ "$(gh api "repos/$GITHUB_REPOSITORY/commits/main" --jq .sha)" == "$GITHUB_SHA" ]] || fail_release "main changed before activation"
remote_release publish "$release" "$SITE_DIGEST"
