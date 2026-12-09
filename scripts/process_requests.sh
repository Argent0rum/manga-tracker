#!/usr/bin/env bash
# Works through every open "[add]" / "[remove]" request (issues opened by the repository owner), oldest first,
# then answers "[check]" requests (the website's "Check now" button) by looking for new chapters right away.
# Each one is saved and pushed before the next, then answered and closed. Requests that GitHub's queue
# skipped are picked up by the next run, because every run (and every release check) sweeps them all.
set -euo pipefail
REPO="$GITHUB_REPOSITORY"; OWNER="$GITHUB_REPOSITORY_OWNER"
git config user.name "github-actions[bot]"
git config user.email "41898282+github-actions[bot]@users.noreply.github.com"
nums=$(gh api "repos/$REPO/issues?state=open&creator=$OWNER&per_page=100" \
  -q '[.[] | select(.pull_request == null) | select(.title | startswith("[add]") or startswith("[remove]")) | .number] | sort | .[]')
[ -z "$nums" ] && echo "No open add / remove requests."
for NUM in $nums; do
  echo "::group::Request #$NUM"
  gh api "repos/$REPO/issues/$NUM" > issue.json
  python - <<'P'
import json
i = json.load(open("issue.json"))
open("body.txt", "w").write(i.get("body") or "")
open("title.txt", "w").write(i.get("title") or "")
P
  git pull -q --rebase origin main || true
  if ISSUE_BODY="$(cat body.txt)" python scripts/issue_command.py > reply.txt 2> err.txt; then
    git add data docs/data import
    if ! git diff --cached --quiet; then
      git commit -q -m "$(cat title.txt)"
      for try in 1 2 3; do
        if git push -q origin HEAD:main; then break; fi
        # something else was saved meanwhile: start again from the newest data
        git fetch -q origin main && git reset -q --hard origin/main
        ISSUE_BODY="$(cat body.txt)" python scripts/issue_command.py > reply.txt
        git add data docs/data import
        git diff --cached --quiet || git commit -q -m "$(cat title.txt)"
      done
    fi
    cat reply.txt
    gh issue comment "$NUM" --repo "$REPO" --body-file reply.txt
    gh issue close "$NUM" --repo "$REPO"
  else
    echo "Request #$NUM failed:"; cat err.txt
    printf 'Something went wrong with this request, it will be tried again on the next run.\n\n```\n%s\n```\n' "$(tail -5 err.txt)" > reply.txt
    # say so once, not on every retry
    if [ "$(python -c "import json;print(json.load(open('issue.json')).get('comments',0))")" = "0" ]; then
      gh issue comment "$NUM" --repo "$REPO" --body-file reply.txt || true
    fi
  fi
  echo "::endgroup::"
done

# "Check now": one check answers every open [check] request. CHECK_DONE=1 means this run has just checked.
checks=$(gh api "repos/$REPO/issues?state=open&creator=$OWNER&per_page=100" \
  -q '[.[] | select(.pull_request == null) | select(.title | startswith("[check]")) | .number] | sort | .[]')
[ -z "$checks" ] && exit 0
if [ "${CHECK_DONE:-0}" = "1" ]; then
  msg="Checked just now, together with the regular check. Reload the site in a minute or two to see anything new."
else
  git pull -q --rebase origin main || true
  found=$(python scripts/check_releases.py | tail -1)
  git add docs/data data
  if ! git diff --cached --quiet; then
    git commit -q -m "New releases $(date -u +%Y-%m-%dT%H:%MZ) (check now)"
    for try in 1 2 3; do git push -q origin HEAD:main && break; git pull -q --rebase origin main; done
  fi
  msg="Checked just now: ${found/ new releases recorded/ new chapter updates found}. Reload the site in a minute or two to see them."
fi
for NUM in $checks; do
  gh issue comment "$NUM" --repo "$REPO" --body "$msg"
  gh issue close "$NUM" --repo "$REPO"
done
