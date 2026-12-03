#!/usr/bin/env bash
# Production quote publication, called only after the actual Berlin-time gate.
set -euo pipefail
: "${PRICE_EXPECTED_SESSION:?missing expected session}"
: "${GITHUB_RUN_ID:?missing run id}"
: "${GITHUB_RUN_ATTEMPT:?missing run attempt}"
Q=public/data/quotes.json
L=public/data/vwce-price.json
H=public/data/price-history
OPS=scripts/price/ops.mjs
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
node "$OPS" candidate "$Q" "$PRICE_EXPECTED_SESSION"
cp "$Q" "$tmp/candidate.json"
wanted=$(node "$OPS" digest "$tmp/candidate.json")
allowed() {
  local bad
  bad=$(grep -vE '^public/data/(quotes\.json|vwce-price\.json|price-history/[A-Z0-9]+\.json)$' || true)
  if [[ -n "$bad" ]]; then
    echo "::error::unexpected price publication files: $bad"
    return 1
  fi
}
git status --porcelain --untracked-files=all | cut -c4- | allowed
git fetch origin main
git show "origin/main:$Q" > "$tmp/main.json"
current=$(node "$OPS" digest "$tmp/main.json")
if [[ "$wanted" != "$current" ]]; then
  # Generated against a specific main snapshot; never overwrite another
  # concurrent quote/history update with files based on an older snapshot.
  if ! git diff --quiet HEAD origin/main -- "$Q" "$L" "$H"; then
    echo "::error::UNPUBLISHED_MAIN: main price data changed while fetching; retry with new base"
    exit 1
  fi
  # Reuse an existing open proposal only if its exact candidate matches.
  gh pr list --base main --state open --limit 100 --json number,headRefName,headRefOid > "$tmp/prs.json"
  node --input-type=module -e '
    import fs from "node:fs";
    const rows=JSON.parse(fs.readFileSync(process.argv[1]));
    if(rows.length>=100) throw Error("PR list may be truncated");
    const p=rows.filter(r=>r.headRefName.startsWith("chore/price-"));
    if(p.length>1) throw Error("multiple open price PRs; no merge");
    if(p.length) console.log([p[0].number,p[0].headRefName,p[0].headRefOid].join(" "));
  ' "$tmp/prs.json" > "$tmp/open"
  if [[ -s "$tmp/open" ]]; then
    read -r PR BRANCH HEAD_SHA < "$tmp/open"
    git fetch origin "$BRANCH"
    [[ "$(git rev-parse FETCH_HEAD)" == "$HEAD_SHA" ]]
    git show "FETCH_HEAD:$Q" > "$tmp/existing.json"
    if [[ "$(node "$OPS" digest "$tmp/existing.json")" != "$wanted" ]]; then
      echo "::error::UNPUBLISHED_MAIN: different price PR pending; not replacing it"
      exit 1
    fi
    gh pr diff "$PR" --name-only | allowed
  else
    # Economic changes after an already merged same-date PR get a NEW branch
    # and PR. The run/attempt suffix also avoids reopening a merged PR.
    BRANCH="$(node "$OPS" branch "$tmp/candidate.json" "$PRICE_EXPECTED_SESSION" "$GITHUB_RUN_ID")-$GITHUB_RUN_ATTEMPT"
    git config user.name "github-actions[bot]"
    git config user.email "41898282+github-actions[bot]@users.noreply.github.com"
    git switch -c "$BRANCH"
    git add -- "$Q" "$L" "$H"
    git diff --cached --name-only | allowed
    git diff --cached --quiet && { echo "::error::UNPUBLISHED_MAIN: no staged changes"; exit 1; }
    git commit -m "chore(data): validated VWCE/VALL closed session $PRICE_EXPECTED_SESSION"
    HEAD_SHA=$(git rev-parse HEAD)
    git push -u origin "$BRANCH"
    gh pr create --base main --head "$BRANCH" --title "chore(data): verified quotes $PRICE_EXPECTED_SESSION" \
      --body "Data-only proposal for both ETFs. Requires all PR CI checks and verified publication to main and Pages."
    PR=$(gh pr list --head "$BRANCH" --base main --state open --json number --jq '.[0].number // empty')
    [[ "$PR" =~ ^[0-9]+$ ]]
  fi
  echo "PRICE_PR=$PR HEAD=$HEAD_SHA"
  # Wait for the complete Test and Deploy PR evidence, not merely test-build.
  # gh pr checks can exit 1/8 while checks are pending, so validate its JSON.
  ready=false
  for i in $(seq 1 36); do
    if gh pr checks "$PR" --json name,state,workflow > "$tmp/checks.json" 2>/dev/null || [[ -s "$tmp/checks.json" ]]; then
      set +e
      node --input-type=module -e '
        import fs from "node:fs";
        let a; try {a=JSON.parse(fs.readFileSync(process.argv[1]))} catch {process.exit(2)}
        if(!Array.isArray(a)) process.exit(2);
        if(a.some(c=>["FAILURE","CANCELLED","TIMED_OUT","ACTION_REQUIRED","STALE","STARTUP_FAILURE"].includes(c.state))) process.exit(3);
        for(const n of ["test-build","edge-smoke","preview-smoke"]) if(!a.some(c=>c.name===n&&c.workflow==="Test and Deploy"&&c.state==="SUCCESS")) process.exit(2);
        if(a.some(c=>!["SUCCESS","SKIPPED","NEUTRAL"].includes(c.state))) process.exit(2);
      ' "$tmp/checks.json"
      state=$?
      set -e
      if [[ "$state" == 0 ]]; then ready=true; break; fi
      if [[ "$state" == 3 ]]; then echo "::error::UNPUBLISHED_MAIN: PR CI failed"; exit 1; fi
    fi
    sleep 25
  done
  if [[ "$ready" != true ]]; then echo "::error::UNPUBLISHED_MAIN: PR CI not green within limit"; exit 1; fi
  # Exact head only. Refuse when another PR moved financial data meanwhile.
  git fetch origin main
  git show "origin/main:$Q" > "$tmp/latest.json"
  latest=$(node "$OPS" digest "$tmp/latest.json")
  if [[ "$latest" != "$current" && "$latest" != "$wanted" ]]; then
    echo "::error::UNPUBLISHED_MAIN: main changed while waiting for CI"
    exit 1
  fi
  if [[ "$latest" != "$wanted" ]]; then
    gh pr merge "$PR" --auto --squash --match-head-commit "$HEAD_SHA"
  fi
else
  echo "Both ETFs already match main; verifying Pages, not assuming success."
fi

# A successful run requires actual economic data equality on main AND public
# Pages (cache-busted), never just a green PR or accepted auto-merge request.
last=UNPUBLISHED_MAIN
for i in $(seq 1 36); do
  if git fetch origin main && git show "origin/main:$Q" > "$tmp/main.json"; then
    if [[ "$(node "$OPS" digest "$tmp/main.json")" == "$wanted" ]]; then
      last=UNPUBLISHED_PAGES
      if curl --fail --silent --show-error --max-time 20 -H 'Cache-Control: no-cache' \
        "https://ziegepapa.github.io/quy-vwce-cho-be/data/quotes.json?verify=$GITHUB_RUN_ID-$GITHUB_RUN_ATTEMPT-$i" -o "$tmp/pages.json" \
        && node "$OPS" status "$tmp/candidate.json" "$tmp/main.json" "$tmp/pages.json"; then
        echo "PUBLICATION_PASS asOf=$PRICE_EXPECTED_SESSION main=$(git rev-parse origin/main)"
        node "$OPS" candidate "$tmp/pages.json" "$PRICE_EXPECTED_SESSION"
        exit 0
      fi
    fi
  fi
  sleep 25
done
echo "::error::$last: candidate did not reach both main and Pages within limit"
exit 1
