#!/bin/zsh
# The sfk ui server: who it answers, what it runs, its token and its jobs. Usage: zsh tests/ui/run.zsh
emulate -L zsh
setopt pipefail no_nomatch extended_glob

REPO=${0:A:h:h:h} TESTS=${0:A:h}
T=${STACKFORK_TEST_WORK:-${TMPDIR:-/tmp}}
[[ -z $STACKFORK_TEST_WORK ]] && T=${T%/}/stackfork-test-ui
T=${T:A}
[[ ${T:t} == stackfork-test* && $T != $REPO && $T != $REPO/* && $T != $HOME ]] || { print "refusing to use $T as the work folder (its name must start with stackfork-test, outside the repo)"; exit 2 }
mkdir -p $T
NODE=$(node -p process.execPath 2>/dev/null)
[[ -n $NODE ]] || { print "node not found"; exit 2 }
REAL_HOME=$HOME
home_sig() { { cat $REAL_HOME/.stackfork/config.json; ls -R $REAL_HOME/.stackfork/ui } 2>/dev/null | shasum }
REAL_SIG=$(home_sig)

# Built into a copy of the package, never into cli/dist: live workspace hooks run that one.
PKGDIR=$T/build/cli FAKEDIR=$T/fake/cli
rm -rf $T/build $T/fake && mkdir -p $PKGDIR $FAKEDIR
for f in package.json skills node_modules; do ln -s $REPO/cli/$f $PKGDIR/$f; done
for f in $REPO/src/*.Hosting(N); do mkdir -p $T/build/src && ln -s $f $T/build/src/${f:t}; done
( cd $REPO/cli && npx tsc -p . --outDir $PKGDIR/dist ) >$T/build.log 2>&1
grep -q 'error TS' $T/build.log && { cat $T/build.log; exit 2 }
[[ -f $PKGDIR/dist/cli.js && -f $PKGDIR/dist/ui/server.js ]] || { cat $T/build.log; exit 2 }
cp -R $PKGDIR/dist $FAKEDIR/dist && cp $TESTS/fake-cli.mjs $FAKEDIR/dist/cli.js
for f in package.json node_modules; do ln -s $REPO/cli/$f $FAKEDIR/$f; done
REAL=$PKGDIR/dist/cli.js FAKE=$FAKEDIR/dist/cli.js
MRC=0; node $TESTS/config-model.mjs $PKGDIR/dist >$T/model.log 2>&1 || MRC=$?

H=$T/home HUB=$T/home/.stackfork STUBS=$T/stubs ARGV=$T/argv.log
rm -rf $H $STUBS $ARGV $ARGV.follow && mkdir -p $H $STUBS
for n in open xdg-open; do print -r -- "#!/bin/sh
printf '%s\n' \"\$*\" >> $T/open.log" > $STUBS/$n; chmod +x $STUBS/$n; done
TPATH=$STUBS:${NODE:h}:/usr/bin:/bin:/usr/sbin:/sbin
free_port() { /usr/bin/python3 -c 'import socket; s=socket.socket(); s.bind(("127.0.0.1",0)); print(s.getsockname()[1])' }
PORT=$(free_port) PORT2=$(free_port) PORT3=$(free_port)
URL=http://127.0.0.1:$PORT

typeset -a FAILED
PASSN=0
ok()  { print -r -- "PASS  $1"; (( PASSN++ )) }
nok() { print -r -- "FAIL  $1"; [[ -n ${2-} ]] && print -r -- "      ${2[1,600]}"; FAILED+=("$1") }
t() { local name=$1; shift; if eval "$*"; then ok "$name"; else nok "$name" "cond: $* | code=$CODE | body: ${BODY[1,300]}"; fi }

typeset -a PIDS
cleanup() { for p in $PIDS; do kill $p 2>/dev/null; done }
trap cleanup EXIT

# The UI on $1 (cli.js) and $2 (port), with its hub in $3; extra env in UX. Waits until it answers with its token.
start_ui() {
  ( cd $T && exec env -i HOME=$H PATH=$TPATH STACKFORK_HOME=$3 FAKE_LOG=$ARGV STACKFORK_WS=leaked "${UX[@]}" $NODE $1 ui --no-open --port $2 ) >>$T/ui.out 2>&1 &
  UI_PID=$! UX=()
  PIDS+=($UI_PID)
  local i
  for i in {1..100}; do
    [[ -f $3/ui/token ]] && curl -sf -o /dev/null -H "X-Stackfork-Token: $(<$3/ui/token)" http://127.0.0.1:$2/api/hello && break
    sleep 0.1
  done
  TOK=$(<$3/ui/token)
}
typeset -a UX
# api <method> <path> [body]: CODE and BODY of the answer, with the token unless NOTOK is set.
api() {
  local out
  local -a data
  [[ -n ${3-} ]] && data=(--data-binary "$3")
  out=$(curl -s -w '\n%{http_code}' -X $1 -H "X-Stackfork-Token: ${NOTOK:-$TOK}" -H 'Content-Type: application/json' $data http://127.0.0.1:${P:-$PORT}$2)
  CODE=${out##*$'\n'} BODY=${out%$'\n'*}
}
run_argv() { api POST /api/sfk "$(jq -nc --argjson a $1 '{argv: $a}')" }
lines() { [[ -f $ARGV ]] && wc -l < $ARGV | tr -d ' ' || print 0 }
# Waits for job $1 to end; JOB is its last answer.
wait_job() {
  local i
  for i in {1..100}; do
    api GET /api/jobs/$1
    JOB=$BODY
    [[ $(jq -r .done <<< $JOB) == true ]] && return 0
    sleep 0.1
  done
  return 1
}

print "== requests"
start_ui $FAKE $PORT $HUB
WL=$ARGV.follow
for i in {1..50}; do [[ -f $WL && $(wc -l < $WL) -ge 2 ]] && break; sleep 0.1; done
sleep 0.5
WPIDS=(${(f)"$(jq -r .pid $WL)"})
t "config page model: diffOps, units, targets, refs, check links" '[[ $MRC == 0 ]] || { cat $T/model.log; false }'
t "sfk ui starts ls --follow --json and doctor --follow --json, once each, and they run" \
  '[[ $(jq -sc "map(.argv) | sort" $WL) == "[[\"doctor\",\"--follow\",\"--json\"],[\"ls\",\"--follow\",\"--json\"]]" ]] && kill -0 $WPIDS'
t "the token file holds 48 hex characters" '[[ $TOK =~ "^[0-9a-f]{48}$" ]]'
t "the token file has mode 0600" '[[ $(stat -f %Lp $HUB/ui/token 2>/dev/null || stat -c %a $HUB/ui/token) == 600 ]]'
t "the ui folder has mode 0700" '[[ $(stat -f %Lp $HUB/ui 2>/dev/null || stat -c %a $HUB/ui) == 700 ]]'
BODY=$(curl -s $URL/) CODE=$(curl -s -o /dev/null -w '%{http_code}' $URL/)
t "GET / answers the page" '[[ $CODE == 200 ]] && grep -q "<title>Workspaces" <<< $BODY'
t "GET / holds no token" '! grep -q $TOK <<< $BODY'
t "no page holds the token" '! curl -s $URL/settings $URL/ws/101-demo $URL/ws/101-demo/services $URL/new $URL/health $URL/config | grep -q $TOK'
HEALTH=$(curl -s $URL/health) SYSTEMS=$(curl -s $URL/systems) Q="'"
CACHED="cached ? [${Q}--cached${Q}] : []"
t "Health reads sfk doctor --cached on load and shows when it was checked; Run again runs sfk doctor" \
  'grep -qF -- $CACHED <<< $HEALTH && grep -qF "READY.then(() => run(true))" <<< $HEALTH && grep -qF "() => run(false)" <<< $HEALTH && grep -qF "${Q}Checked ${Q} + since(doc.value.at)" <<< $HEALTH'
t "Systems reads sfk doctor --cached-only on load, never a full doctor; Check logins runs sfk doctor" \
  'grep -qF -- "cached ? [${Q}--cached-only${Q}] : []" <<< $SYSTEMS && grep -qF "  check(true);" <<< $SYSTEMS && grep -qF "() => check(false)" <<< $SYSTEMS && grep -qF "d.cached === false ? ${Q}Logins not checked yet${Q}" <<< $SYSTEMS'
t "every page answers" '(for p in / /sessions /systems /config /health /new /settings /ws/101-demo /ws/101-demo/services; do [[ $(curl -s -o /dev/null -w "%{http_code}" $URL$p) == 200 ]] || exit 1; done)'
t "headers: no-store, nosniff, DENY" 'curl -sI $URL/ | tr -d "\r" | grep -qi "^cache-control: no-store" && curl -sI $URL/ | tr -d "\r" | grep -qi "^x-content-type-options: nosniff" && curl -sI $URL/ | tr -d "\r" | grep -qi "^x-frame-options: DENY"'
CODE=$(curl -s -o /dev/null -w '%{http_code}' -H "Host: localhost:$PORT" $URL/)
t "Host localhost:<port> is local too" '[[ $CODE == 200 ]]'
CODE=$(curl -s -o /dev/null -w '%{http_code}' -H "Host: evil.example:$PORT" $URL/)
t "a wrong Host gets 403" '[[ $CODE == 403 ]]'
CODE=$(curl -s -o /dev/null -w '%{http_code}' -H "Host: evil.example" -H "X-Stackfork-Token: $TOK" -X POST --data-binary '{"argv":["ls"]}' $URL/api/sfk)
t "a wrong Host gets 403 on the API, token or not" '[[ $CODE == 403 ]]'
CODE=$(curl -s -o /dev/null -w '%{http_code}' -H "Origin: http://evil.example" $URL/)
t "a wrong Origin gets 403" '[[ $CODE == 403 ]]'
N0=$(lines)
CODE=$(curl -s -o /dev/null -w '%{http_code}' -H "Origin: http://evil.example" -H "X-Stackfork-Token: $TOK" -X POST --data-binary '{"argv":["ls"]}' $URL/api/sfk)
t "a wrong Origin gets 403 on the API and runs nothing" '[[ $CODE == 403 && $(lines) == $N0 ]]'
CODE=$(curl -s -o /dev/null -w '%{http_code}' -H "Origin: http://localhost:$PORT" -H "X-Stackfork-Token: $TOK" $URL/api/hello)
t "the UI's own Origin passes" '[[ $CODE == 200 ]]'
NOTOK=none api GET /api/hello
t "a token that is not one gets 403" '[[ $CODE == 403 ]]'
CODE=$(curl -s -o /dev/null -w '%{http_code}' -X POST --data-binary '{"argv":["ls"]}' $URL/api/sfk)
t "no token header at all gets 403 and runs nothing" '[[ $CODE == 403 && $(lines) == $N0 ]]'
NOTOK=${TOK//?/0} api POST /api/sfk '{"argv":["ls"]}'
t "a wrong token of the same length gets 403 and runs nothing" '[[ $CODE == 403 && $(lines) == $N0 ]]'
NOTOK=${TOK[1,20]} api POST /api/sfk '{"argv":["ls"]}'
t "a shorter token gets 403" '[[ $CODE == 403 ]]'
api POST /api/sfk "{\"argv\":[\"ls\"],\"pad\":\"$(printf 'x%.0s' {1..70000})\"}"
t "a body over 64 KB gets 413 and runs nothing" '[[ $CODE == 413 && $(lines) == $N0 ]]'
api POST /api/sfk 'not json'
t "a body that is not JSON gets 400" '[[ $CODE == 400 ]]'
api GET /api/jobs/999
t "an unknown job gets 404" '[[ $CODE == 404 ]]'
api GET /api/nothing
t "an unknown API path gets 404" '[[ $CODE == 404 ]]'
CODE=$(curl -s -o /dev/null -w '%{http_code}' $URL/nothing)
t "an unknown page gets 404" '[[ $CODE == 404 ]]'

print "== what runs"
typeset -a READS JOBS ASPIRE DENIED
READS=('["ls"]' '["ls","101-demo"]' '["ls","--running","--stack","sample"]' '["doctor","--stack","sample"]' '["doctor","--cached","--stack","sample"]' '["doctor","--cached-only","--stack","sample"]' '["check","main","--explain","web"]'
  '["ext"]' '["ext","dev-ledger","--copy"]' '["ext","--secrets"]' '["sessions","main","--archived"]' '["stacks"]'
  '["open","101-demo","--claude","--session","local_8c2f41d0"]' '["open","101-demo","--code"]' '["open","main","--dashboard"]' '["open","101-demo","--app","web"]' '["open","101-demo","--logs","web"]'
  '["modules"]' '["modules","enable","playwright"]' '["modules","disable","playwright"]' '["modules","disable","sessions"]' '["modules","check","targets"]'
  '["settings"]' '["settings","get","ui.theme"]' '["settings","set","ui.theme","dark"]'
  '["config","get","services.jsonc"]' '["config","get","secrets.jsonc"]'
  '["ls","--git"]' '["ls","--git","--running","--stack","sample"]' '["targets","101-demo"]' '["targets","main"]' '["targets","101-demo","api.quotes=dev","web.service-bus.env=","api.log-level=verbose"]'
  '["up","101-demo","--dry-run"]' '["down","main","--dry-run"]' '["rm","101-demo","--dry-run"]' '["rm","101-demo","--dry-run","--expect","0123456789abcdef"]'
  '["ls","101-demo","--diff","api"]' '["ls","main","--diff","Shop.Web.Client"]' '["doctor","--ext","dev-ledger","--stack","sample"]' '["open","101-demo","--code","api"]' '["open","--code","101-demo"]'
  '["ls","--git","--stack","sample"]' '["sessions","101-demo"]' '["open","101-demo","--claude"]' '["open","main","--claude","--session","2f1c9a7e-41d0-4b8e-9c3a-0d5e6f7a8b9c"]'
  '["targets","102-off","shop-web.auth=stage"]' '["targets","101-demo","shop-api.sql="]' '["targets","101-demo","shop-web.ledger=local","gateway.catalog-api=stage"]'
  "$(jq -nc '["targets","101-demo"] + [range(38) | "svc\(.).dep=dev"]')"
  '["open","101-demo","--code","--claude"]' '["ls","main","--stack","sample"]' '["doctor","--ext","sql-dev","--stack","sample"]' '["ls","main","--diff","api","--stack","sample"]')
JOBS=('["new","101-demo","--base","api=feature/x","--base","web=dev","--base","quotes=HEAD-fix"]' '["new","101-demo","--base","Shop.Web.Client=release/2026.12_x-1"]' '["up","101-demo"]' '["down","main"]' '["rm","101-demo"]'
  '["up","101-demo","--expect","0123456789abcdef"]' '["down","main","--expect","0123456789abcdef"]' '["rm","101-demo","--expect","0123456789abcdef"]')
ASPIRE=('["aspire","--ws","101-demo","resource","web","restart"]' '["aspire","--ws","101-demo","resource","api","switch-quotes","--value","dev"]' '["aspire","--ws","101-demo","logs","web"]'
  '["aspire","--ws","101-demo","resource","web","start"]' '["aspire","--ws","101-demo","resource","web","stop"]' '["aspire","--ws","101-demo","resource","api","switch-service-bus-env-prefix","--value","workspace"]')
for a in $READS; do
  N0=$(lines)
  run_argv $a
  want=$(jq -c '. + ["--json"]' <<< $a)
  t "runs exactly sfk $(jq -r 'join(" ")' <<< $a) --json" \
    '[[ $CODE == 200 && $(lines) == $((N0 + 1)) && $(tail -n 1 $ARGV | jq -c .argv) == $want && $(jq -c "[.lines[] | select(.type == \"result\")][0].data.argv" <<< $BODY) == $want ]]'
done
for a in $JOBS; do
  N0=$(lines)
  run_argv $a
  n=$(jq -r .job <<< $BODY)
  want=$(jq -c '. + ["--json"]' <<< $a)
  t "a job: sfk $(jq -r 'join(" ")' <<< $a) --json, its output read back" \
    '[[ $CODE == 200 && $n == <-> ]] && wait_job $n && [[ $(lines) == $((N0 + 1)) && $(tail -n 1 $ARGV | jq -c .argv) == $want && $(jq -c "[.lines[] | select(.type == \"result\")][0].data.argv" <<< $JOB) == $want ]]'
done
for a in $ASPIRE; do
  N0=$(lines)
  run_argv $a
  t "aspire gets no --json: sfk $(jq -r 'join(" ")' <<< $a)" \
    '[[ $CODE == 200 && $(lines) == $((N0 + 1)) && $(tail -n 1 $ARGV | jq -c .argv) == $(jq -c . <<< $a) && $(jq -r .text <<< $BODY) == "ran "* ]]'
done
N0=$(lines)
api POST /api/sfk '{"argv":["ls"],"stack":"sample"}'
t "the page's stack goes to STACKFORK_STACK" '[[ $CODE == 200 && $(tail -n 1 $ARGV | jq -r .stack) == sample ]]'
t "STACKFORK_WS of the server's own shell never reaches a command" '[[ $(jq -sc "map(.ws) | unique" $ARGV) == "[null]" ]]'
api POST /api/sfk '{"argv":["ls"],"stack":"--evil"}'
t "a stack that is not a name gets 400" '[[ $CODE == 400 && $(lines) == $((N0 + 1)) ]]'

DENIED=('["hook","block-main-checkout"]' '["stacks","add","/tmp/x"]' '["stacks","rm","sample"]' '["ui"]' '["ui","agent","install"]' '["heal"]' '["gc"]'
  '["ext","--reveal"]' '["ext","dev-ledger","--reveal"]' '["rm","101-demo","--force"]' '["ls","--json"]' '["ls","-h"]' '["--version"]'
  '["new","--base","api=x"]' '["new","-rf"]' '["up","101-demo","extra"]' '["open","101-demo","--evil"]' '["open","--app","x","--app","y"]'
  '["settings","set","open.code","rm -rf ~"]' '["settings","set","agent","x"]' '["modules","enable","--all"]' '["flow","state"]' '["modules","enable","flow"]' '["settings","set","flow.moves.plan","off"]' '["config","get","flow.jsonc"]'
  '["aspire","ps"]' '["aspire","--ws","101-demo","start"]' '["aspire","--ws","101-demo","resource","web","restart","--apphost","/x"]' '["aspire","--ws","-x","logs","web"]'
  '["open","101-demo","--logs","-x"]' '["open","101-demo","--logs"]' '["aspire","--ws","101-demo","resource","web","start","--value"]'
  '[]' '["ls",1]' '"ls"' '["url"]' '["path","api"]' '["config","get","../etc/passwd"]' '["config","write","secrets.jsonc","--expect","none"]'
  '["config","edit","stack.jsonc","--expect","x"]' '["config","secret","a:b"]' '["config","secret","k","--reveal"]'
  '["ls","--git","--fresh"]' '["ls","--git","--follow"]' '["targets"]' '["targets","api.quotes=dev"]' '["targets","101-demo","api.quotes"]' '["targets","101-demo","-x"]'
  '["targets","101-demo","api.quotes=dev; rm -rf ~"]' '["targets","101-demo","-api.quotes=dev"]' '["targets","101-demo","--stack","sample"]'
  '["up","101-demo","--expect"]' '["up","101-demo","--expect","nothex"]' '["up","101-demo","--expect","0123456789ABCDEF"]' '["down","main","--dry-run","--dry-run"]'
  '["rm","101-demo","--dry-run","--force"]' '["rm","--dry-run"]' '["up","101-demo","--dry-run","extra"]'
  '["ls","--git","--stack"]' '["ls","--git","--stack","-x"]' '["ls","--git","--git"]' '["sessions","101-demo","--archived","--archived"]' '["sessions","101-demo","--all"]' '["sessions","101-demo","main"]'
  '["up","101-demo","--expect","0123456789abcde"]' '["up","101-demo","--expect","0123456789abcdef0"]' '["up","101-demo","--expect","0123456789abcdef","--expect","0123456789abcdef"]'
  '["ls","101-demo","--diff"]' '["ls","101-demo","--diff","-x"]' '["ls","101-demo","--diff","../x"]' '["doctor","--ext"]' '["doctor","--ext","-x"]' '["doctor","--ext","a b"]'
  '["open","101-demo","--code","a b"]' '["open","101-demo","--code","api","extra"]' '["open","101-demo","--code","api","--code","web"]'
  '["open","101-demo","--claude","--session"]' '["open","101-demo","--claude","--session","-x"]' '["open","101-demo","--claude","--session","a b"]'
  '["new","101-demo","--base","api=a..b"]' '["new","101-demo","--base","api=a//b"]' '["new","101-demo","--base","api=a/.b"]' '["new","101-demo","--base","api=x.lock"]'
  '["new","101-demo","--base","api=x.lock/y"]' '["new","101-demo","--base","api=x/"]' '["new","101-demo","--base","api=x."]' '["new","101-demo","--base","api=a b"]' '["new","101-demo","--base","api=a@{1}"]' '["new","101-demo","--base","api=HEAD"]'
  '["targets","main","shop-web=stage"]' '["targets","101-demo","shop-web.auth=stage","--expect","0123456789abcdef"]' '["targets","101-demo","shop-web.auth=st age"]'
  "$(jq -nc '["targets","101-demo"] + [range(39) | "svc\(.).dep=dev"]')")
for a in $DENIED; do
  N0=$(lines)
  api POST /api/sfk "{\"argv\":$a}"
  t "refused, nothing spawned: $a" '[[ $CODE == 403 && $(jq -r .code <<< $BODY) == not-allowed && $(lines) == $N0 ]]'
done
api POST /api/sfk '{"argv":["ls"],"stdin":"text"}'
t "stdin for a command that takes none is refused" '[[ $CODE == 403 && $(lines) == $N0 ]]'
api POST /api/sfk '{"argv":["config","write","stack.jsonc","--expect","none"]}'
t "config write without stdin is refused: an empty file is never written by accident" '[[ $CODE == 403 && $(lines) == $N0 ]]'
api POST /api/sfk '{"argv":["config","edit","stack.jsonc","--expect","none"]}'
t "config edit without stdin is refused" '[[ $CODE == 403 && $(lines) == $N0 ]]'
api POST /api/sfk '{"argv":["config","edit","secrets.jsonc","--expect","none"],"stdin":"[]"}'
t "config edit of secrets.jsonc is refused" '[[ $CODE == 403 && $(jq -r .code <<< $BODY) == not-allowed && $(lines) == $N0 ]]'
api POST /api/sfk '{"argv":["config","secret","k"],"stdin":7}'
t "stdin that is not text is refused" '[[ $CODE == 403 && $(lines) == $N0 ]]'
api POST /api/sfk "$(jq -nc '{argv: ["config","write","stack.jsonc","--expect","0123456789abcdef","--dry-run"], stdin: "{\n  \"name\": \"x\"\n}\n"}')"
t "config write gets its text on stdin" '[[ $CODE == 200 && $(lines) == $((N0 + 1)) && $(tail -n 1 $ARGV | jq -r .stdin) == $'"'"'{\n  "name": "x"\n}'"'"' && $(tail -n 1 $ARGV | jq -c .argv) == "[\"config\",\"write\",\"stack.jsonc\",\"--expect\",\"0123456789abcdef\",\"--dry-run\",\"--json\"]" ]]'
api POST /api/sfk '{"argv":["config","secret","dev-api-key"],"stdin":"S3CRET-VALUE"}'
t "config secret gets the value on stdin" '[[ $CODE == 200 && $(tail -n 1 $ARGV | jq -r .stdin) == S3CRET-VALUE ]]'
api POST /api/sfk '{"argv":["config","secret","dev-api-key","--remove"],"stdin":""}'
t "config secret --remove runs with an empty stdin" '[[ $CODE == 200 && $(tail -n 1 $ARGV | jq -c .argv) == "[\"config\",\"secret\",\"dev-api-key\",\"--remove\",\"--json\"]" ]]'
EDITS='[{"path":["services","web","port"],"value":5001},{"path":["services","api","home"],"remove":true}]'
api POST /api/sfk "$(jq -nc --arg s $EDITS '{argv: ["config","edit","services.jsonc","--expect","0123456789abcdef","--dry-run"], stdin: $s}')"
t "config edit gets its edits on stdin" '[[ $CODE == 200 && $(tail -n 1 $ARGV | jq -r .stdin) == $EDITS && $(tail -n 1 $ARGV | jq -c .argv) == "[\"config\",\"edit\",\"services.jsonc\",\"--expect\",\"0123456789abcdef\",\"--dry-run\",\"--json\"]" ]]'
api POST /api/sfk '{"argv":["config","secret","dev-cs","--cs"],"stdin":"S3CRET-CS"}'
t "config secret --cs gets the value on stdin" '[[ $CODE == 200 && $(tail -n 1 $ARGV | jq -r .stdin) == S3CRET-CS && $(tail -n 1 $ARGV | jq -c .argv) == "[\"config\",\"secret\",\"dev-cs\",\"--cs\",\"--json\"]" ]]'
t "no secret value reaches the UI log" '! grep -q S3CRET $HUB/ui/ui.log'
SVC=$(curl -s $URL/ws/101-demo/services)
t "the Services page: Logs through sfk open --logs, switches through switch-<dep> --value" 'grep -qF "${Q}--logs${Q}, r.name" <<< $SVC && grep -qF "${Q}switch-${Q} + dep, ${Q}--value${Q}" <<< $SVC'
t "the Services page: unhealthy filter pill, Start all and Stop all, groups without Group rows" \
  'grep -qF "${Q}aria-pressed${Q}: String(onlyBad)" <<< $SVC && grep -qF "Start all" <<< $SVC && grep -qF "Stop all" <<< $SVC && grep -qF "type !== ${Q}Group${Q}" <<< $SVC && grep -qF "${Q} of ${Q} + m.length + ${Q} running${Q}" <<< $SVC'
sed -n '/<script>/,/<\/script>/p' <<< $SVC | sed '1d;$d' > $T/services.js
t "the Services page script parses" '[[ -s $T/services.js ]] && node --check $T/services.js'
LIST=$(curl -s $URL/) WS=$(curl -s $URL/ws/101-demo) SESS=$(curl -s $URL/sessions) NEW=$(curl -s $URL/new)
t "the list page: Repos from ls --git with the page's stack, Needs you filter, waiting banner" \
  'grep -qF "[${Q}ls${Q}, ${Q}--git${Q}].concat(stackName ? [${Q}--stack${Q}, stackName] : [])" <<< $LIST && grep -qF "[${Q}need${Q}, ${Q}Needs you${Q}]" <<< $LIST && grep -qF "Claude waits for permission" <<< $LIST && grep -qF "[${Q}open${Q}, r.id, ${Q}--claude${Q}, ${Q}--session${Q}, w.id]" <<< $LIST'
t "Up, Down and Remove preview a dry run, then run with --expect <plan>; a changed plan offers Review again" \
  '(for p in $LIST $WS $SVC; do grep -qF "sfk([verb, id, ${Q}--dry-run${Q}])" <<< $p && grep -qF "[p.verb, id, ${Q}--expect${Q}, d.plan]" <<< $p || exit 1; done) && grep -qF "Review again" <<< $LIST && grep -qF "sfk rm --force" <<< $LIST'
t "the workspace page: Repos from ls --git with the row's stack (the page's for main), focus reads at most every 5 s, unpushed not known" \
  'grep -qF "const st = ID === ${Q}main${Q} ? stackName : row.stack;" <<< $WS && grep -qF "st ? [${Q}ls${Q}, ${Q}--git${Q}, ${Q}--stack${Q}, st] : [${Q}ls${Q}, ${Q}--git${Q}]" <<< $WS && grep -qF "(ID !== ${Q}main${Q} && !row) || Date.now() - reposAt < 5000" <<< $WS && grep -qF "never fetched" <<< $WS && grep -qF "g.unpushed === null ? el(${Q}div${Q}, { className: ${Q}small warnt${Q}, textContent: ${Q}unpushed not known${Q} })" <<< $WS'
t "the Services page: a saved target whose live switch failed is a note, and the stopped panel's Up gets focus back" \
  'grep -qF "l.type === ${Q}warning${Q} && l.code === ${Q}switch-failed${Q}" <<< $SVC && grep -qF "${Q}Saved, but not applied now: ${Q} + w.message" <<< $SVC && grep -qF "b.dataset.life = ID + ${Q} up panel${Q}" <<< $SVC && grep -qF "review(id, up, after, reload, true, b.dataset.life)" <<< $SVC && grep -qF "lifeFocus(p.from || id + ${Q} ${Q} + p.verb)" <<< $SVC'
t "the Services page: a stopped stack reads sfk targets and saves a choice through it" \
  'grep -qF "sfk([${Q}targets${Q}, ID])" <<< $SVC && grep -qF "answer([${Q}targets${Q}, ID, set])" <<< $SVC && grep -qF "its only target, read-only" <<< $SVC && grep -qF "${Q}switched in ${Q}" <<< $SVC'
t "the Sessions page: reads --archived, a Waiting only filter, Clear filters" \
  'grep -qF "sfk([${Q}sessions${Q}, r.id, ${Q}--archived${Q}])" <<< $SESS && grep -qF "id=\"waiting\"" <<< $SESS && grep -qF "Waiting only" <<< $SESS && grep -qF "No session matches these filters." <<< $SESS && grep -qF "Clear filters" <<< $SESS && grep -qF "[${Q}open${Q}, ws.id, ${Q}--claude${Q}, ${Q}--session${Q}, s.id]" <<< $SESS'
t "the Sessions page: with the module off the filter bar hides with the table" 'grep -qF "document.querySelector(${Q}.bar${Q}).hidden = true;" <<< $SESS'
t "Health: only kind tool rows in Tools, Needed by, paths with ~, port pool under Stack" \
  'grep -qF "c.kind === ${Q}tool${Q} ? ${Q}tools${Q}" <<< $HEALTH && grep -qF "${Q}services.jsonc: ${Q}" <<< $HEALTH && grep -qF "tilde(c.path)" <<< $HEALTH && grep -qF "${Q}Port pool${Q}" <<< $HEALTH'
t "New workspace: targets from sfk targets main, sent 30 at a time, up through a dry run and --expect" \
  'grep -qF "sfk([${Q}targets${Q}, ${Q}main${Q}])" <<< $NEW && grep -qF "answer([${Q}targets${Q}, id].concat(argv.slice(i, i + 30)))" <<< $NEW && grep -qF "[${Q}up${Q}, id, ${Q}--dry-run${Q}]" <<< $NEW && grep -qF "argv.concat(${Q}--expect${Q}, d.plan)" <<< $NEW && grep -qF "Target of " <<< $NEW'
t "New workspace: a base is trimmed of origin/ and checked as a ref; an id already taken; one Open VS Code and Claude through sfk open" \
  'grep -qF "replace(/^origin[/]/, ${Q}${Q})" <<< $NEW && grep -qF "refProblem(b)" <<< $NEW && grep -qF "${Q} already exists.${Q}" <<< $NEW && grep -qF "[${Q}open${Q}, at].concat(OPEN.map((o) => o.flag))" <<< $NEW'
t "the list page: each running card reads sfk ls <id> (with the stack for main), services, targets moved off default, activity" \
  'grep -qF "sfk([${Q}ls${Q}, id].concat(id === ${Q}main${Q} && stackName ? [${Q}--stack${Q}, stackName] : []))" <<< $LIST && grep -qF "${Q}not running${Q}" <<< $LIST && grep -qF "${Q}defaults${Q}" <<< $LIST && grep -qF "${Q}idle ${Q}" <<< $LIST'
t "the workspace page: per-repo VS Code and Diff through sfk open --code <Folder> and sfk ls --diff <Folder>" \
  'grep -qF "[${Q}open${Q}, ID, ${Q}--code${Q}, g.folder]" <<< $WS && grep -qF "[${Q}ls${Q}, ID, ${Q}--diff${Q}, g.folder]" <<< $WS && grep -qF "sfk(argv)" <<< $WS'
t "the workspace page: Diff on main sends the page's stack" \
  'grep -qF "ID === ${Q}main${Q} && stackName ? [${Q}ls${Q}, ${Q}main${Q}, ${Q}--diff${Q}, g.folder, ${Q}--stack${Q}, stackName]" <<< $WS'
t "the workspace page: a button's click clears the last Runs line first" \
  'grep -A1 -F "b.addEventListener(${Q}click${Q}, async () => {" <<< $WS | grep -qF "fill(\$(${Q}ran${Q}));"'
t "the Services page: Used by and the stop warning read targets and switches both (deps)" \
  'grep -qF "const t = x && deps(x)[u.dep]; return x && x.state === RUN && t && t.current === ${Q}local${Q};" <<< $SVC && grep -qF "t = s && deps(s)[x.dep] ? deps(s)[x.dep].current : null;" <<< $SVC'
t "New workspace: the id counter is out of the live message, the id max is at most 64, the ports note says estimate" \
  'grep -qF "${Q}aria-hidden${Q}: ${Q}true${Q}, textContent: id.length + ${Q} / ${Q} + max" <<< $NEW && grep -qF "Math.min(rule().idMax || 64, 64)" <<< $NEW && grep -qF "r.state === ${Q}unknown${Q}) ? ${Q}; an estimate" <<< $NEW'
sed -n "/^function refProblem/,/^}/p" <<< $NEW > $T/ref.js
t "New workspace: refProblem refuses HEAD, not a name that starts with it" \
  '[[ -s $T/ref.js ]] && node -e "eval(require(\"fs\").readFileSync(process.argv[1], \"utf8\")); process.exit(refProblem(\"HEAD\") && !refProblem(\"HEAD-fix\") && !refProblem(\"feature/HEAD\") ? 0 : 1)" $T/ref.js'
t "the Services page: start, stop and restart preview first, Also start, Used by, will listen on, no endpoint" \
  'grep -qF "Also start " <<< $SVC && grep -qF "${Q}Used by${Q}" <<< $SVC && grep -qF "${Q}will listen on ${Q}" <<< $SVC && grep -qF "${Q}no endpoint${Q}" <<< $SVC && grep -qF "none: judge from its logs" <<< $SVC'
t "every page script parses" \
  '(for p in / /sessions /systems /config /health /new /settings /ws/101-demo /ws/101-demo/services /ws/main /ws/main/services; do curl -s $URL$p | sed -n "/<script>/,/<\/script>/p" | sed "1d;\$d" > $T/page.js; [[ -s $T/page.js ]] && node --check $T/page.js || { print -r -- "      $p does not parse"; exit 1 }; done)'
CONFIG=$(curl -s $URL/config)
t "the Config page edits through config edit and never asks for --reveal" '[[ $(curl -s -o /dev/null -w "%{http_code}" $URL/config) == 200 ]] && ! grep -q $TOK <<< $CONFIG && grep -qF "${Q}config${Q}, ${Q}edit${Q}" <<< $CONFIG && ! grep -qF -- --reveal <<< $CONFIG'
t "the Config page: add, rename and remove entries; Check runs sfk doctor --ext per environment" \
  'grep -qF "+ Add service" <<< $CONFIG && grep -qF "+ Add external" <<< $CONFIG && grep -qF "+ Add environment" <<< $CONFIG && grep -qF "+ Add repo" <<< $CONFIG && grep -qF "+ Add hook" <<< $CONFIG && grep -qF "Rename…" <<< $CONFIG && grep -qF "sfk([${Q}doctor${Q}, ${Q}--ext${Q}, r.n].concat(stackName ? [${Q}--stack${Q}, stackName] : []))" <<< $CONFIG'

print "== jobs"
UX=(FAKE_SLEEP=3)
kill $UI_PID; sleep 0.3
for i in {1..30}; do kill -0 $WPIDS[1] 2>/dev/null || kill -0 $WPIDS[2] 2>/dev/null || break; sleep 0.1; done
t "stopping sfk ui stops the watchers it started" '! kill -0 $WPIDS[1] 2>/dev/null && ! kill -0 $WPIDS[2] 2>/dev/null'
start_ui $FAKE $PORT $HUB
OLD=$TOK
run_argv '["up","101-demo"]'
n=$(jq -r .job <<< $BODY)
JPID=$(jq -r .pid $HUB/ui/jobs/$n.json)
kill $UI_PID; sleep 0.5
t "the server is gone" '! curl -s -o /dev/null $URL/'
t "its job runs on" '[[ $JPID == <-> ]] && kill -0 $JPID 2>/dev/null'
start_ui $FAKE $PORT $HUB
t "a new start gets a new token" '[[ $TOK != $OLD ]]'
api GET /api/jobs/$n
t "the old token no longer works" '[[ -n $TOK ]] && NOTOK=$OLD api GET /api/jobs/$n && [[ $CODE == 403 ]]'
t "the new server reads the job to its end" 'wait_job $n && [[ $(jq -c "[.lines[].type]" <<< $JOB) == "[\"progress\",\"result\"]" ]]'
api GET "/api/jobs/$n?from=1"
t "?from=<line> skips the lines read before" '[[ $(jq -c "[.lines[].type]" <<< $BODY) == "[\"result\"]" && $(jq .next <<< $BODY) == 2 ]]'
kill $UI_PID

print "== sfk ui"
OUT=$( cd $T && env -i HOME=$H PATH=$TPATH STACKFORK_HOME=$T/hub-claude CLAUDECODE=1 $NODE $REAL ui --no-open --port $PORT2 --json 2>&1 ); RC=$?
t "sfk ui refuses inside Claude: human-only, exit 1" '[[ $RC == 1 && $(tail -n 1 <<< $OUT | jq -r .code) == human-only ]]'
t "the refusal writes no token and listens nowhere" '[[ ! -e $T/hub-claude/ui/token ]] && ! curl -s -o /dev/null http://127.0.0.1:$PORT2/'
OUT=$( cd $T && env -i HOME=$H PATH=$TPATH STACKFORK_HOME=$T/hub-claude CLAUDECODE=1 $NODE $REAL ui --no-open --port $PORT2 2>&1 ); RC=$?
t "without --json the refusal is one line on stderr" '[[ $RC == 1 && $OUT == "stackfork: stackfork ui is run by the human"* ]]'
OUT=$( cd $T && env -i HOME=$H PATH=$TPATH STACKFORK_HOME=$T/hub-claude $NODE $REAL ui --bogus --json 2>&1 ); RC=$?
t "an unknown option is a usage error" '[[ $RC == 2 && $(tail -n 1 <<< $OUT | jq -r .code) == usage ]]'

rm -rf $T/hub-real
start_ui $REAL $PORT2 $T/hub-real
P=$PORT2 run_argv '["modules"]'
t "through the real CLI: sfk modules --json answers every module" '[[ $CODE == 200 && $(jq -c "[.lines[-1].data[].name]" <<< $BODY) == "[\"stack\",\"ports\",\"targets\",\"playwright\",\"sessions\"]" ]]'
P=$PORT2 run_argv '["settings","set","ui.theme","dark"]'
t "through the real CLI: settings set ui.theme writes config.json" '[[ $CODE == 200 && $(jq -r .ui.theme $T/hub-real/config.json) == dark ]]'
t "the next page opens in the saved theme" 'grep -q "data-pref=\"dark\"" <<< "$(curl -s http://127.0.0.1:$PORT2/)"'
P=$PORT2 run_argv '["modules","enable","playwright"]'
t "a human-only command runs from the UI, which runs outside Claude" '[[ $CODE == 200 && $(jq -r .modules.playwright $T/hub-real/config.json) == true ]]'
OUT=$( cd $T && env -i HOME=$H PATH=$TPATH STACKFORK_HOME=$T/hub-real $NODE $REAL ui --no-open --port $PORT2 --json 2>&1 ); RC=$?
t "sfk ui again reuses the running server" '[[ $RC == 0 && $(tail -n 1 <<< $OUT | jq -c .data) == "{\"url\":\"http://127.0.0.1:$PORT2/\",\"port\":$PORT2,\"reused\":true}" ]]'
t "the UI log names what ran" 'grep -q "modules enable playwright: exit 0" $T/hub-real/ui/ui.log'
OUT=$( cd $T && env -i HOME=$H PATH=$TPATH STACKFORK_HOME=$T/hub-real $NODE $REAL ui --port $PORT2 2>&1 ); RC=$?
t "sfk ui without --no-open opens the page with the token in the fragment only" '[[ $RC == 0 && $(tail -n 1 $T/open.log) == "http://127.0.0.1:$PORT2/#t=$(<$T/hub-real/ui/token)" ]] && ! grep -q "$(<$T/hub-real/ui/token)" <<< $OUT'
kill $UI_PID
/usr/bin/python3 -m http.server $PORT3 --bind 127.0.0.1 >/dev/null 2>&1 &
PIDS+=($!)
sleep 0.5
OUT=$( cd $T && env -i HOME=$H PATH=$TPATH STACKFORK_HOME=$T/hub-real $NODE $REAL ui --no-open --port $PORT3 --json 2>&1 ); RC=$?
t "a port another program holds: exists, exit 1" '[[ $RC == 1 && $(tail -n 1 <<< $OUT | jq -r .code) == exists ]]'

print "== sfk ui agent"
# launchctl is a stub that logs its arguments; bootstrap marks the agent loaded, bootout unloads it.
print -r -- "#!/bin/sh
printf '%s\n' \"\$*\" >> $T/launchctl.log
case \"\$1\" in
  print) [ -f $T/agent.loaded ] || exit 113; printf '\tstate = running\n\tpid = 4242\n' ;;
  bootstrap) touch $T/agent.loaded ;;
  bootout) [ -f $T/agent.loaded ] || exit 3; rm -f $T/agent.loaded ;;
esac" > $STUBS/launchctl
chmod +x $STUBS/launchctl
rm -f $T/launchctl.log $T/agent.loaded
PL=$H/Library/LaunchAgents/dev.stackfork.ui.plist
agent() { OUT=$( cd $T && env -i HOME=$H PATH=$TPATH STACKFORK_HOME=$T/hub-agent "${UX[@]}" $NODE $REAL ui agent "$@" --json 2>&1 ); RC=$?; UX=() }
UX=(CLAUDECODE=1) agent install
t "ui agent install inside Claude: human-only, nothing written" '[[ $RC == 1 && $(tail -n 1 <<< $OUT | jq -r .code) == human-only && ! -e $PL && ! -e $T/launchctl.log ]]'
if [[ $OSTYPE == darwin* ]]; then
  agent status
  t "ui agent status before install: not installed, not loaded" '[[ $RC == 0 && $(tail -n 1 <<< $OUT | jq -c "[.data.installed, .data.loaded, .data.pid]") == "[false,false,null]" ]]'
  rm -f $T/launchctl.log
  agent install
  t "ui agent install writes the plist: sfk ui --no-open from this cli.js, the hub kept" \
    '[[ $RC == 0 ]] && grep -q "<string>$REAL</string><string>ui</string><string>--no-open</string>" $PL && grep -q "<key>STACKFORK_HOME</key><string>$T/hub-agent</string>" $PL && grep -q "<key>Label</key><string>dev.stackfork.ui</string>" $PL'
  t "the plist is valid and restarts sfk ui only after a failure" '/usr/bin/plutil -lint $PL >/dev/null && [[ $(/usr/bin/plutil -extract KeepAlive.SuccessfulExit raw $PL) == false ]]'
  t "install unloads an old agent, then bootstraps the new one" '[[ $(sed -n 1p $T/launchctl.log) == "bootout gui/$(id -u)/dev.stackfork.ui" && $(sed -n 2p $T/launchctl.log) == "bootstrap gui/$(id -u) $PL" ]]'
  agent status
  t "ui agent status: installed, loaded, its pid" '[[ $RC == 0 && $(tail -n 1 <<< $OUT | jq -c "[.data.installed, .data.loaded, .data.pid]") == "[true,true,4242]" ]]'
  agent uninstall
  t "ui agent uninstall: unloaded and the plist gone" '[[ $RC == 0 && ! -e $PL && ! -e $T/agent.loaded && $(tail -n 1 $T/launchctl.log) == "print gui/$(id -u)/dev.stackfork.ui" ]] && grep -qx "bootout gui/$(id -u)/dev.stackfork.ui" $T/launchctl.log'
  agent restart
  t "ui agent takes install, uninstall or status" '[[ $RC == 2 && $(tail -n 1 <<< $OUT | jq -r .code) == usage ]]'
else
  agent install
  t "ui agent is macOS only" '[[ $RC == 1 && $(tail -n 1 <<< $OUT | jq -r .code) == not-supported && ! -e $PL ]]'
fi

t "the real ~/.stackfork is unchanged" '[[ $(home_sig) == $REAL_SIG ]]'

print
print "$PASSN passed, ${#FAILED} failed"
(( ${#FAILED} == 0 ))
