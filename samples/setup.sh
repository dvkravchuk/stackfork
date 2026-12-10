#!/bin/sh
set -eu

[ $# -eq 1 ] || { echo "usage: $0 <root>" >&2; exit 2; }
here=$(cd "$(dirname "$0")" && pwd)
mkdir -p "$1"
root=$(cd "$1" && pwd)
stacks="Sample.Stack Polyglot.Stack"
repos=$(cd "$here/repos" && ls)
copied="$stacks"
for repo in $repos; do copied="$copied repos/$repo"; done
for path in $copied .origins; do
  [ -e "$root/$path" ] && { echo "$root/$path already exists" >&2; exit 1; }
done

mkdir -p "$root/repos" "$root/.origins"
for path in $copied; do
  cp -R "$here/$path" "$root/$path"
  find "$root/$path" \( -name bin -o -name obj -o -name .aspire -o -name node_modules -o -name .venv -o -name __pycache__ \
    -o -name target -o -name dist -o -name .angular \) -type d -prune -exec rm -rf {} +
done

for stack in $stacks; do
  cp "$root/$stack/secrets.example.jsonc" "$root/$stack/secrets.jsonc"
done

for repo in $repos; do
  git -C "$root/repos/$repo" init -q -b main
  git -C "$root/repos/$repo" add -A
  git -C "$root/repos/$repo" -c user.name=sample -c user.email=sample@example.com commit -q -m "$repo"
  git init -q --bare "$root/.origins/$repo.git"
  git -C "$root/repos/$repo" remote add origin "$root/.origins/$repo.git"
  git -C "$root/repos/$repo" push -q -u origin main
done

for stack in $stacks; do echo "$root/$stack"; done
