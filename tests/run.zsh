#!/bin/zsh
emulate -L zsh
setopt pipefail no_nomatch extended_glob

REPO=${0:A:h:h} TESTS=${0:A:h}
T=${STACKFORK_TEST_WORK:-${TMPDIR:-/tmp}}
[[ -z $STACKFORK_TEST_WORK ]] && T=${T%/}/stackfork-test
T=${T:A}
[[ ${T:t} == stackfork-test* && $T != $REPO && $T != $REPO/* && $T != $HOME ]] || { print "refusing to use $T as the work folder (its name must start with stackfork-test, outside the repo)"; exit 2 }
mkdir -p $T
REAL_HOME=$HOME
FIX=$TESTS/fixtures/sample
H=$T/home R=$T/home/src O=$T/origins CTL=$T/ctl LOG=$T/log STUBS=$T/stubs TMP=$T/tmp
BIN=$T/bin/stackfork
# Built into a copy of the package, never into cli/dist: live workspace hooks run that one.
PKGDIR=$T/build/cli
V=$(jq -r .version $REPO/cli/package.json)
CLI=$PKGDIR/dist/cli.js NODE=$(node -p process.execPath 2>/dev/null)
TPATH=$STUBS:${$(command -v dotnet):A:h}:/usr/bin:/bin:/usr/sbin:/sbin
mac() { [[ $OSTYPE == darwin* ]] }
unset STACKFORK_WS STACKFORK_STACK

# Registries, temp files, the live and doctor watchers' files and the pool claims (ports/) are left out: stacks run for real change them during a run.
home_sig() { { cat $REAL_HOME/.stackfork/config.json; ls $REAL_HOME/.stackfork | grep -v -e '\.tmp$' -e '^live\.' -e '^doctor\.' -e '^ports$' } 2>/dev/null | shasum }
REAL_HOME_SIG=$(home_sig)
ZPROFILE_SHA=$(shasum $REAL_HOME/.zprofile 2>/dev/null)

[[ -n $NODE ]] || { print "node not found"; exit 2 }
rm -rf $T/build && mkdir -p $PKGDIR $T/build/src
for f in package.json skills node_modules; do ln -s $REPO/cli/$f $PKGDIR/$f; done
for f in $REPO/src/*.Hosting(N); do ln -s $f $T/build/src/${f:t}; done
( cd $REPO/cli && { [[ -d node_modules ]] || npm ci } && npx tsc -p . --outDir $PKGDIR/dist && chmod +x $PKGDIR/dist/cli.js ) >$T/build.log 2>&1 || { cat $T/build.log; exit 2 }
rm -rf $T/bin && mkdir -p $T/bin
for n in stackfork sfk; do print -r -- "#!/bin/sh
exec '$NODE' '$CLI' \"\$@\"" > $T/bin/$n; done
chmod +x $T/bin/*

typeset -a FAILED
PASSN=0
ok()  { print -r -- "PASS  $1"; (( PASSN++ )) }
nok() { print -r -- "FAIL  $1"; [[ -n ${2-} ]] && print -r -- "      ${2[1,600]}"; FAILED+=("$1") }
t() { local name=$1; shift; if eval "$*"; then ok "$name"; else nok "$name" "cond: $* | rc=$RC | out: ${OUT[1,300]} | err: ${ERR[1,300]}"; fi }
has()  { grep -qE -- "$1" <<< "$OUT" }
herr() { grep -qE -- "$1" <<< "$ERR" }
untoken() { sed -E -e 's/Secrets://g' -e 's/(\?code=)?\{secret:[^}]*\}//g' }
data() { tail -n 1 <<< "$OUT" | jq -c .data }
ev() { jq -e -s "any(.[]; $1)" <<< "$OUT" >/dev/null }
lastlog() { tail -n 1 $LOG/$1.log 2>/dev/null }

typeset -a X
C=$T
# X: extra env, C: cwd; both reset after each call.
dh() {
  ( cd $C && exec env -i HOME=$H PATH=$TPATH USER=$USER TMPDIR=$TMPDIR LANG=en_US.UTF-8 \
      STACKFORK_TEST_LOG=$LOG STACKFORK_TEST_CTL=$CTL "${X[@]}" $BIN "$@" ) >$LOG/.out 2>$LOG/.err
  RC=$?
  OUT=$(<$LOG/.out) ERR=$(<$LOG/.err)
  X=() C=$T
}
# Runs the hook as Claude Code does: exec form from settings.local.json, an empty env but HOME and HX.
typeset -a HX
hook() {
  local -a cmd
  cmd=("${(@f)$(jq -r --arg n $1 '.hooks[][].hooks[] | select(.args[-1] == $n) | .command, .args[]' $WS/.claude/settings.local.json)}")
  ( cd ${3:-$WS} && exec env -i HOME=$H PATH=/usr/bin:/bin "${HX[@]}" "${cmd[@]}" ) <<< "$2" >$LOG/.out 2>$LOG/.err
  RC=$?
  OUT=$(<$LOG/.out) ERR=$(<$LOG/.err)
  HX=()
}
edit_json() { jq -nc --arg cwd $1 --arg f $2 '{session_id:"s1",transcript_path:"/tmp/t.jsonl",cwd:$cwd,hook_event_name:"PreToolUse",tool_name:"Edit",tool_input:{file_path:$f,old_string:"a",new_string:"b"}}' }
nb_json()   { jq -nc --arg cwd $1 --arg f $2 '{session_id:"s1",cwd:$cwd,hook_event_name:"PreToolUse",tool_name:"NotebookEdit",tool_input:{notebook_path:$f,new_source:"x"}}' }
start_json() { jq -nc --arg cwd $1 '{session_id:"s1",cwd:$cwd,hook_event_name:"SessionStart",source:"startup"}' }
bash_json() { jq -nc --arg cwd $1 --arg c $2 '{session_id:"s1",cwd:$cwd,hook_event_name:"PreToolUse",tool_name:"Bash",tool_input:{command:$c,description:"d"}}' }
sha_of() { git --git-dir=$O/$1.git rev-parse $2 }
wt_list() { git -C $R/$1 worktree list --porcelain | grep '^worktree ' | sed 's/^worktree //' }
rm -rf $H $O $CTL $LOG $STUBS $TMP
mkdir -p $H $R $O $CTL $LOG $STUBS $TMP $H/.local/bin
# What the stub's aspire start writes into hooks.done, as the AppHost would after a successful up.
print quotes=local > $CTL/hooks.done
export HOME=$H GIT_CONFIG_NOSYSTEM=1

cat > $H/.gitconfig <<EOF
[user]
	name = Test User
	email = test@example.invalid
[core]
	excludesFile = $H/.gitignore_global
[init]
	defaultBranch = main
[advice]
	detachedHead = false
EOF
print -r -- "CLAUDE.local.md" > $H/.gitignore_global

cat > $STUBS/pbcopy <<'EOF'
#!/bin/sh
cat > "$STACKFORK_TEST_LOG/clipboard"
EOF
chmod +x $STUBS/pbcopy
cat > $STUBS/aspire <<'EOF'
#!/bin/sh
printf '%s\n' "$*" >> "$STACKFORK_TEST_LOG/aspire.log"
# --follow: a JSON line per item (1 s late with follow.delay), then running until killed, keeping its aspire command line (ps --follow exits 3 with follow.fail);
# plain ps and describe exit 2 s after printing, as aspire does, or ps takes 20 s with ps.slow.
lines='import json, sys; d = json.load(open(sys.argv[1])); [print(json.dumps(x), flush=True) for x in (d[sys.argv[2]] if len(sys.argv) > 2 else d)]'
follow() { echo $$ >> "$STACKFORK_TEST_CTL/follow.pids"; [ -f "$STACKFORK_TEST_CTL/follow.delay" ] && sleep 1; [ -f "$1" ] && /usr/bin/python3 -c "$lines" "$@"; while :; do sleep 1; done; }
case "$1" in
  --version) echo "17.0.1+stub" ;;
  ps)
    [ -f "$STACKFORK_TEST_CTL/ps.fail" ] && { echo "stub: ps failed" >&2; exit 3; }
    case " $* " in *" --follow "*) [ -f "$STACKFORK_TEST_CTL/follow.fail" ] && exit 3; follow "$STACKFORK_TEST_CTL/ps.json" ;; esac
    [ -f "$STACKFORK_TEST_CTL/ps.slow" ] && sleep 20
    if [ -f "$STACKFORK_TEST_CTL/ps.json" ]; then cat "$STACKFORK_TEST_CTL/ps.json"; else echo '[]'; fi
    exec sleep 2 ;;
  describe)
    case " $* " in *" --follow "*) follow "$STACKFORK_TEST_CTL/describe.json" resources ;; esac
    [ -f "$STACKFORK_TEST_CTL/describe.fail" ] && { echo "stub: describe failed" >&2; exit 9; }
    echo "Finding AppHosts..."
    if [ -f "$STACKFORK_TEST_CTL/describe.path" ]; then cat "$(cat "$STACKFORK_TEST_CTL/describe.path")"; else cat "$STACKFORK_TEST_CTL/describe.json"; fi
    echo
    echo "A new version of Aspire is available: 17.0.2"
    exec sleep 2 ;;
  resource) [ "$3" = start ] && { echo '{}'; sleep 1; exit 6; }; [ -f "$STACKFORK_TEST_CTL/resource.fail" ] && { echo "stub: resource failed" >&2; exit 5; }; echo "stub aspire $*" ;;
  start|stop) [ "$1" = start ] && { printf '%s\n' "${STACKFORK_TARGETS-unset}" >> "$STACKFORK_TEST_LOG/targets-env.log"; printf '%s|%s\n' "${STACKFORK_WORKSPACE-unset}" "${ASPIRE_ALLOW_UNSECURED_TRANSPORT-unset}" >> "$STACKFORK_TEST_LOG/workspace-env.log"; }; exec /usr/bin/python3 "$(dirname "$0")/aspire_state.py" "$@" ;;
  doctor) if [ -f "$STACKFORK_TEST_CTL/aspire-doctor.json" ]; then cat "$STACKFORK_TEST_CTL/aspire-doctor.json"; else echo "stub aspire $*"; fi ;;
  exit-7) exit 7 ;;
  *) echo "stub aspire $*" ;;
esac
EOF
cat > $STUBS/aspire_state.py <<'EOF'
import json, os, sys
ctl = os.environ["STACKFORK_TEST_CTL"]
f = os.path.join(ctl, "ps.json")
args = sys.argv[1:]
apphost = args[args.index("--apphost") + 1].rstrip("/")
ps = json.load(open(f)) if os.path.exists(f) else []
if args[0] == "start":
    if os.path.exists(os.path.join(ctl, "start.fail")):
        print("stub: start failed", file=sys.stderr)
        sys.exit(4)
    if os.path.exists(os.path.join(ctl, "start.sleep")):
        open(os.path.join(ctl, "start.started"), "w").close()
        import time; time.sleep(30)
    if os.path.exists(os.path.join(ctl, "hooks.done")):
        import shutil; shutil.copy(os.path.join(ctl, "hooks.done"), os.path.join(os.path.dirname(apphost), "hooks.done"))
    n = len(ps) + 1
    if not os.path.exists(os.path.join(ctl, "start.unlisted")): ps.append({"appHostPath": apphost + "/Sample.Stack.AppHost.csproj", "status": "Running",
               "dashboardUrl": f"https://localhost:{17200 + n}/login?t=tok{n}", "appHostPid": 50000 + n})
    print("AppHost started successfully.")
else:
    if os.path.exists(os.path.join(ctl, "stop.fail")):
        print("stub: stop failed", file=sys.stderr)
        sys.exit(5)
    ps = [p for p in ps if not p["appHostPath"].startswith(apphost + "/")]
    print("AppHost stopped.")
json.dump(ps, open(f, "w"), indent=2)
EOF
cat > $STUBS/yarn <<'EOF'
#!/bin/sh
printf '%s|%s\n' "$PWD" "$*" >> "$STACKFORK_TEST_LOG/yarn.log"
[ "$1" = --version ] && { echo 1.22.22; exit 0; }
[ -f "$STACKFORK_TEST_CTL/yarn.sleep" ] && sleep 60
[ -f "$STACKFORK_TEST_CTL/yarn.fail" ] && { echo "stub: yarn install failed" >&2; exit 1; }
mkdir -p node_modules && echo stub > node_modules/.yarn-stub
EOF
print -r -- "#!/bin/sh
printf '%s\n' \"\$*\" >> \"\$STACKFORK_TEST_LOG/code.log\"" > $STUBS/code
cat > $STUBS/open <<'EOF'
#!/bin/sh
printf '%s\n' "$*" >> "$STACKFORK_TEST_LOG/open.log"
[ -f "$STACKFORK_TEST_CTL/open.fail" ] && { echo "stub: could not open $*" >&2; exit 1; }
exit 0
EOF
cp $STUBS/open $STUBS/xdg-open
cat > $STUBS/claude <<'EOF'
#!/bin/sh
printf '%s|%s\n' "$PWD" "$*" >> "$STACKFORK_TEST_LOG/claude.log"
EOF
cat > $STUBS/git <<'EOF'
#!/bin/sh
case " $* " in *" status "*) printf '%s\n' "$*" >> "$STACKFORK_TEST_LOG/git.log" ;; esac
case " $* " in *" rev-list --count HEAD --not --remotes "*) [ -f "$STACKFORK_TEST_CTL/remotes.fail" ] && { echo "stub: rev-list failed" >&2; exit 128; } ;; esac
if [ "$3" = worktree ] && [ "$4" = add ] && [ -f "$STACKFORK_TEST_CTL/wt.sleep" ]; then
  /usr/bin/git "$@"; rc=$?
  touch "$STACKFORK_TEST_CTL/wt.added"; sleep 3; exit $rc
fi
exec /usr/bin/git "$@"
EOF
cat > $STUBS/hookstub <<'EOF'
#!/bin/sh
printf '%s|%s|%s|%s|%s|%s|%s\n' "$1" "$STACKFORK_ID" "$STACKFORK_ROOT" "$STACKFORK_PORT_START" "${STACKFORK_APPHOST_DIR-unset}" "$STACKFORK_SECRETS" "$(pwd -P)" >> "$STACKFORK_TEST_LOG/hooks.log"
printf 'hook %s %s\n' "$1" "$STACKFORK_ID" >> "$STACKFORK_TEST_LOG/aspire.log"
printf '%s\n' "${STACKFORK_STACK-unset}" >> "$STACKFORK_TEST_LOG/hookstack.log"
EOF
cat > $STUBS/cp <<'EOF'
#!/bin/sh
printf '%s\n' "$*" >> "$STACKFORK_TEST_LOG/cp.log"
[ -f "$STACKFORK_TEST_CTL/cp.fail" ] && { echo "stub: cp failed" >&2; exit 1; }
exec /bin/cp "$@"
EOF
chmod +x $STUBS/aspire $STUBS/yarn $STUBS/code $STUBS/open $STUBS/xdg-open $STUBS/claude $STUBS/git $STUBS/hookstub $STUBS/cp

mkrepo() {
  local f=$1 b=$2
  git init -q -b $b $R/$f
  ( cd $R/$f && print -r -- "readme $f" > README.md && mkdir -p src && print "class A {}" > src/a.cs && eval "${3:-true}" \
    && git add -A && git commit -qm "init $f" )
  git init -q --bare -b $b $O/$f.git
  git -C $R/$f remote add origin $O/$f.git
  git -C $R/$f push -q -u origin $b 2>/dev/null
}
advance() {
  local f=$1 b=$2
  rm -rf $TMP/adv && git clone -q -b $b $O/$f.git $TMP/adv 2>/dev/null
  ( cd $TMP/adv && print -r -- "upstream $b" >> upstream.txt && git add -A && git commit -qm "upstream $b" && git push -q origin $b 2>/dev/null )
  rm -rf $TMP/adv
}
mkrepo api development 'print -r -- CLAUDE.local.md > .gitignore'
mkrepo quotes main
mkrepo web dev 'print -r -- "/node_modules
CLAUDE.local.md" > .gitignore && print -r -- "# yarn lockfile v1" > yarn.lock'
( cd $R/quotes && git switch -qc release && print rel > release.txt && git add -A && git commit -qm release \
  && git push -q origin release 2>/dev/null && git switch -q main )
advance api development; advance quotes main; advance quotes release; advance web dev
git -C $R/api switch -qc feature/main-work
mkdir -p $R/api/docs && print -r -- "api local notes" > $R/api/docs/CLAUDE.local.md
print -r -- "quotes local notes" > $R/quotes/CLAUDE.local.md
print -r -- "web local notes" > $R/web/CLAUDE.local.md
mkdir -p $R/web/node_modules/pkg && print "module.exports = 1" > $R/web/node_modules/pkg/index.js
[[ -z $(git -C $R/api status --porcelain) && -z $(git -C $R/quotes status --porcelain) && -z $(git -C $R/web status --porcelain) ]] \
  || { print "setup: main checkouts not clean"; exit 2 }

S=$R/Sample.Stack
mkdir -p $S/Sample.Stack.AppHost/{Properties,bin/Debug/net11.0,obj} $S/.aspire $S/node_modules/x $S/.vs $S/.playwright-cli $S/docs/old $S/scripts/bin
print '<Project Sdk="Microsoft.NET.Sdk"></Project>' > $S/Sample.Stack.AppHost/Sample.Stack.AppHost.csproj
print 'var builder = DistributedApplication.CreateBuilder(args);' > $S/Sample.Stack.AppHost/AppHost.cs
print '{"profiles":{}}' > $S/Sample.Stack.AppHost/Properties/launchSettings.json
cat > $S/Sample.Stack.AppHost/appsettings.json <<'EOF'
{
  "Repos": { "Root": "../.." },
  "ASPIRE_PROXYLESS_ENDPOINT_PORT_RANGE": "10000-22999"
}
EOF
free_port() { /usr/bin/python3 -c 'import socket; s=socket.socket(); s.bind(("127.0.0.1",0)); print(s.getsockname()[1])' }
HTTP_PORT=$(free_port) RESP_PORT=$(free_port)
/usr/bin/python3 -c '
import http.server, sys
class H(http.server.BaseHTTPRequestHandler):
    def reply(self):
        a, k, x = (self.headers.get(h, "") for h in ("Authorization", "X-Api-Key", "X-Tenant-Id"))
        codes = {"/down": 503, "/missing": 404, "/needsauth": 401, "/redirect": 302}
        code = codes.get(self.path, 200)
        body = b"ok" if self.path == "/health" else ("%s %s auth=[%s] x-api-key=[%s] x-tenant=[%s]" % (self.command, self.path, a, k, x)).encode()
        self.send_response(code)
        if code == 302: self.send_header("Location", "http://127.0.0.1:%s/elsewhere" % self.server.server_port)
        self.send_header("Content-Length", str(len(body))); self.end_headers(); self.wfile.write(body)
    do_GET = do_POST = reply
    def log_message(self, *a): pass
http.server.ThreadingHTTPServer.request_queue_size = 128
http.server.ThreadingHTTPServer(("127.0.0.1", int(sys.argv[1])), H).serve_forever()' $HTTP_PORT > $LOG/http-stub.log 2>&1 &
HTTP_PID=$!
/usr/bin/python3 -c '
import socketserver, sys
class R(socketserver.StreamRequestHandler):
    def handle(self):
        while True:
            head = self.rfile.readline()
            if not head: return
            parts = []
            for _ in range(int(head[1:])):
                self.rfile.readline(); parts.append(self.rfile.readline().strip().decode())
            if parts[0].upper() == "AUTH": self.wfile.write(b"+OK\r\n" if parts[-1] == "SECRETPASS15" and (len(parts) == 2 or parts[1] == "svc") else b"-ERR invalid credentials\r\n")
            elif parts[0].upper() == "PING": self.wfile.write(b"+PONG\r\n")
            else: self.wfile.write(b"-ERR unknown\r\n")
socketserver.ThreadingTCPServer.allow_reuse_address = True
socketserver.ThreadingTCPServer.request_queue_size = 128
socketserver.ThreadingTCPServer(("127.0.0.1", int(sys.argv[1])), R).serve_forever()' $RESP_PORT > $LOG/resp-stub.log 2>&1 &
RESP_PID=$!
sed -e "s/{HTTP_PORT}/$HTTP_PORT/g" -e "s/{RESP_PORT}/$RESP_PORT/g" $FIX/Local.json > $S/secrets.jsonc
print '{"Workspace":{"Name":"stale-leftover"}}' > $S/Sample.Stack.AppHost/appsettings.Workspace.json
print 'main build' > $S/Sample.Stack.AppHost/bin/Debug/net11.0/Sample.Stack.AppHost.dll
print '{}' > $S/Sample.Stack.AppHost/obj/project.assets.json
print '{}' > $S/.aspire/settings.json
print 'x' > $S/node_modules/x/index.js; print 'x' > $S/.vs/x; print 'x' > $S/.playwright-cli/x; print 'x' > $S/scripts/bin/tool
print '# Sample.Stack' > $S/README.md
cp $FIX/stack.jsonc $S/stack.jsonc
sed -e "s/{HTTP_PORT}/$HTTP_PORT/g" $FIX/externals.jsonc > $S/externals.jsonc
print 'file' > $S/swap-to-dir; mkdir -p $S/swap-to-file && print 'x' > $S/swap-to-file/inner
print 'old notes' > $S/docs/old/notes.md
print 'gone soon' > $S/docs/gone.md
print -r -- "bin/
obj/
node_modules/
.aspire/
.vs/
.playwright-cli/
secrets.jsonc
personal.jsonc
appsettings.Workspace.json" > $S/.gitignore
( cd $S && git init -q && git add -A && git commit -qm stack )

# SJ is edited by the tests; SJ0 is the original.
SJ=$S/stack.jsonc SJ0=$TMP/stack.jsonc
cp $SJ $SJ0

WS=$R/.workspaces/101-demo
WS1=$R/.workspaces/102
SNAP=$H/.stackfork/run/101-demo
LS=$S/secrets.jsonc

print "== package"
t "package.json bin exposes stackfork and sfk, both dist/cli.js" \
  '[[ $(jq -c .bin $REPO/cli/package.json) == "{\"stackfork\":\"dist/cli.js\",\"sfk\":\"dist/cli.js\"}" ]]'
t "dist/cli.js starts with a node shebang" '[[ $(head -n 1 $CLI) == "#!/usr/bin/env node" ]]'
rm -rf $T/pkg $T/npm-bin && mkdir -p $T/pkg $T/npm-bin
( cd $REPO/cli && npm pack --ignore-scripts --pack-destination $T/pkg ) >$T/pack.log 2>&1 && tar -xzf $T/pkg/stackfork-*.tgz -C $T/pkg \
  && ln -s $REPO/cli/node_modules $T/pkg/package/node_modules && rm -rf $T/pkg/package/dist && cp -R $PKGDIR/dist $T/pkg/package/dist || { cat $T/pack.log; exit 2 }
PKG_CLI=$T/pkg/package/dist/cli.js
for n in stackfork sfk; do ln -s $PKG_CLI $T/npm-bin/$n; done
t "the packed dist/cli.js is executable" '[[ -x $PKG_CLI ]]'
t "the package ships the stackfork skill and its script, and the stackfork-init skill" '[[ -f $T/pkg/package/skills/stackfork/SKILL.md && -x $T/pkg/package/skills/stackfork/scripts/resource_state.py && -f $T/pkg/package/skills/stackfork-init/SKILL.md && -f $T/pkg/package/skills/stackfork-init/references/repos.md ]]'
RS=$REPO/cli/skills/stackfork/scripts/resource_state.py
{ print 'Finding AppHosts...'; cat $FIX/describe.json } > $TMP/describe.out
OUT=$(python3 $RS $TMP/describe.out)
t "resource_state.py: a line per resource past the banner, targets only, no commands without a name" \
  '[[ ${#${(f)OUT}} == 4 ]] && jq -e -s ".[1] == {name: \"api-kx7fq2mb\", state: \"Running\", health: \"Healthy\", targets: {\"target.quotes\": \"dev\", \"target.log-level\": \"quiet\"}} and .[0].targets == null" <<< $OUT >/dev/null'
OUT=$(python3 $RS $TMP/describe.out web)
t "resource_state.py <name>: the matching resource with its command names" '(( $(wc -l <<< $OUT) == 1 )) && jq -e ".name == \"web-r4ts8nyq\" and .commands == []" <<< $OUT >/dev/null'
mkdir -p $H/.stackfork && jq -n --arg s $S '{stacks: {sample: $s}, default: "sample", agent: "claude", open: {code: "code \"$STACKFORK_CODE_WORKSPACE\""}}' > $H/.stackfork/config.json
by() {
  local n=$1; shift
  ( cd $T && exec env -i HOME=$H PATH=$T/npm-bin:${NODE:h}:$TPATH USER=$USER TMPDIR=$TMPDIR STACKFORK_TEST_LOG=$LOG STACKFORK_TEST_CTL=$CTL $n "$@" ) >$LOG/.out 2>$LOG/.err
  RC=$? OUT=$(<$LOG/.out) ERR=$(<$LOG/.err)
}
by stackfork --help
t "stackfork --help runs through its npm link" '[[ $RC == 0 ]] && has "stackfork new <id>"'
by sfk --help; SFK_HELP=$OUT
by stackfork --help
t "sfk --help prints the same" '[[ $RC == 0 && $SFK_HELP == $OUT ]]'
by stackfork ls; SF_RC=$RC SF_OUT=$OUT
by sfk ls
t "sfk ls prints the same as stackfork ls" '[[ $SF_RC == 0 && $RC == 0 && -n $OUT && $OUT == $SF_OUT && -z $ERR ]]'
t "the real ~/.stackfork is unchanged" '[[ $(home_sig) == $REAL_HOME_SIG ]]'

dh
t "no arguments prints usage, exit 0" '[[ $RC == 0 ]] && has "stackfork new <id>"'
dh frobnicate
t "unknown command: exit 2, one stackfork: line" '[[ $RC == 2 && $ERR == "stackfork: unknown command '"'"'frobnicate'"'"' (stackfork --help)" ]]'
dh ls --bogus
t "unknown option: exit 2" '[[ $RC == 2 ]] && herr "unknown option --bogus"'
dh ls 101-abcdefghijklmnopqrst
t "a 24-char id is valid" '[[ $RC == 1 ]] && herr "no workspace .101-abcdefghijklmnopqrst."'
dh ls 101-abcdefghijklmnopqrstu
t "a 25-char id is invalid" '[[ $RC == 2 ]] && herr "invalid workspace id"'
mv $H/.stackfork/config.json $TMP/config.json
( cd $T && env -i HOME=$H PATH=$TPATH $NODE $PKG_CLI path api ) >$LOG/.out 2>$LOG/.err
RC=$? OUT=$(<$LOG/.out) ERR=$(<$LOG/.err)
t "the installed package without config.json: clear error" '[[ $RC == 1 ]] && herr "no stack registered \(stackfork stacks add <stack folder>\)"'
mv $TMP/config.json $H/.stackfork/config.json
( cd $T && env -i HOME=$H PATH=$TPATH $BIN path api ) >$LOG/.out 2>$LOG/.err
RC=$? OUT=$(<$LOG/.out) ERR=$(<$LOG/.err)
t "the CLI finds the stack through config.json" '[[ $RC == 0 && $OUT == $R/api && -z $ERR ]]'

print "== doctor"
dh doctor
t "doctor exits non-zero when external systems fail" '[[ $RC != 0 ]]'
t "doctor has no VPN row without \"vpn\" in stack.jsonc" '! has "VPN"'
t "doctor names every connection string, an unreachable one as FAIL" \
  'has "^FAIL  sql-dev +192\.0\.2\.1:1433  unreachable$" && has "^FAIL  sql-azure +192\.0\.2\.2:14330  unreachable$" && has "^FAIL  sql-named +192\.0\.2\.3:1433  " && has "^FAIL  rabbitmq-dev +192\.0\.2\.4:5673  unreachable$" && has "^FAIL  service-bus +fake-bus\.invalid:5671  unreachable$" && has "^FAIL  cosmos-dev +fake-cosmos\.invalid:443  unreachable$" && has "^FAIL  redis-dev +192\.0\.2\.7:6380  unreachable$" && has "^FAIL  mongo-dev +192\.0\.2\.8:27018  unreachable$" && has "^FAIL  storage-dev +fakeacct\.blob\.core\.invalid:443  unreachable$" && has "^FAIL  storage-blob +fakeacct2\.blob\.core\.invalid:443  unreachable$" && has "^FAIL  sql-legacy +192\.0\.2\.13:1434  unreachable$" && has "^FAIL  pg-dev +192\.0\.2\.17:5433  unreachable$"'
t "doctor shows a local system that isn't running as off, not FAIL (a stack's Redis too)" 'has "^off   rabbitmq-local +localhost:9  unreachable$" && has "^off   redis-off +localhost:9  unreachable$"'
t "doctor logs in to Redis: PING without a password, AUTH with one; a wrong password fails" \
  'has "^ok    redis-local +127\.0\.0\.1:[0-9]+  PING ok$" && has "^ok    redis-auth +127\.0\.0\.1:[0-9]+  login ok$" && has "^FAIL  redis-badauth +127\.0\.0\.1:[0-9]+  login failed \(ERR invalid credentials\)$"'
t "doctor GETs a deployed service's health path, checks TCP for one without, and FAILs an unreachable one" \
  'has "^ok    dev-quotes +http://127\.0\.0\.1:[0-9]+  /health 200$" && has "^ok    dev-rates-api +http://127\.0\.0\.1:[0-9]+/base  reachable$" && has "^FAIL  dev-gone-api +http://192\.0\.2\.22:8080  unreachable$"'
t "doctor: Server= with Port= and Host=h:port are Postgres on that port" 'has "^FAIL  pg-server +192\.0\.2\.23:5434  unreachable$" && has "^FAIL  pg-hostport +192\.0\.2\.24:5435  unreachable$"'
t "doctor: Redis with an ACL user, and a redis:// URI with credentials, log in" 'has "^ok    redis-acl +127\.0\.0\.1:[0-9]+  login ok$" && has "^ok    redis-uri +127\.0\.0\.1:[0-9]+  login ok$"'
t "doctor: a rabbitmq:// URI without credentials only counts as reachable" 'has "^ok    rabbit-nocreds +127\.0\.0\.1:[0-9]+  reachable \(no credentials in it\)$"'
t "doctor: a connection string that doesn't parse is reported without the parser's text" \
  'has "^FAIL  sql-broken .*  connection string doesn.t parse$" && has "^FAIL  pg-broken .*  connection string doesn.t parse$" && has "^FAIL  rabbit-broken .*  connection string doesn.t parse$" && ! grep -qi leaked <<< "$OUT$ERR"'
t "doctor: a health path answering 503 or 404 is FAIL, 401 is up with the path closed" \
  'has "^FAIL  dev-down-api +http://127\.0\.0\.1:[0-9]+  /down 503$" && has "^FAIL  dev-missing-api +http://127\.0\.0\.1:[0-9]+  /missing 404$" && has "^ok    dev-closed-api +http://127\.0\.0\.1:[0-9]+  /needsauth 401 \(up, the path needs auth\)$"'
t "doctor still checks the other hosts the settings name, by TCP" 'has "^FAIL  fake-api\.invalid:443$" && has "^FAIL  192\.0\.2\.11:9012$"'
t "doctor also checks the hosts of the http(s) URLs in stack.jsonc, services.jsonc and externals.jsonc's variables" 'has "^FAIL  192\.0\.2\.33:15672$"'
t "doctor: an external environment with an http(s) url is a service; one without (a broker) and \"env\" are skipped" \
  'has "^FAIL  local-quotes +http://192\.0\.2\.32:8081  unreachable$" && ! has "^FAIL  192\.0\.2\.32:8081$" && ! has "broker|192\.0\.2\.34|env-"'
t "doctor: externals.jsonc's services, a missing secret as FAIL after the host check" \
  'has "^ok    dev-ledger +http://127\.0\.0\.1:[0-9]+/ledger  /health 200$" && has "^FAIL  stage-ledger +http://127\.0\.0\.1:[0-9]+/ledger  reachable, missing Secrets:ledger-stage$"'
t "doctor: the stack check (no Stackfork.Hosting reference here: the CLI's part only), and the library version skipped" \
  'has "^ok    check: no errors \(1 warning: stackfork check\)$" && has "^skip  Stackfork.Hosting \(no reference in the AppHost.s csproj or aspire.config.json\)$"'
t "doctor never prints secrets or full connection strings (a missing secret's name aside)" '! untoken <<< "$OUT$ERR" | grep -qiE "SECRET|password|AccountKey|amqp://|sb://|\?code|Database="'
t "doctor checks git, aspire, dotnet (a C# AppHost) and the stack's tools with --version" 'has "^ok    git version" && has "^ok    dotnet [0-9]+\." && has "^ok    aspire 17.0.1\+stub$" && has "^ok    yarn 1.22.22$"'
t "doctor: main's proxyless range (the AppHost's appsettings.json) is clear of the workspace pool" 'has "^ok    main ports 10000-22999 clear of the workspace pool 23000-29999$"'
t "doctor output is only check lines" '! grep -vqE "^(ok    |FAIL  |skip  |off   |warn  |hint: )" <<< $OUT'
cp $LS $TMP/secrets.jsonc
sed "s/\"ConnectionStrings\": {/&$(for i in {1..6}; do print -n "\"slow-dns-$i\": \"s$i.slow.test:$RESP_PORT\","; done)/" $TMP/secrets.jsonc > $LS
X=(NODE_OPTIONS="--import $TESTS/fixtures/slow-dns.mjs") dh doctor
cp $TMP/secrets.jsonc $LS
t "doctor: names that resolve slowly, one at a time, still get their full connect time" \
  '(( $(grep -cE "^ok    slow-dns-[1-6] +s[1-6]\.slow\.test:[0-9]+  PING ok$" <<< $OUT) == 6 ))'
dh doctor --only net --json
t "doctor --only net: the VPN and the external systems, each row marked net" \
  'jq -e "(.checks | all(.part == \"net\")) and (.checks | any(.name == \"redis-local\"))" <<< $(data) >/dev/null'
dh doctor --only stack --json
t "doctor --only stack: the stack's own rows (check, hooks, ports), no tool or external system" \
  'jq -e "(.checks | all(.part == \"stack\")) and (.checks | any(.name == \"hooks\")) and (.checks | any(.name == \"main-ports\"))" <<< $(data) >/dev/null'
cp $TESTS/fixtures/aspire-doctor.json $CTL/aspire-doctor.json
dh doctor --only machine --json
rm $CTL/aspire-doctor.json
t "doctor --only machine: the tools and aspire doctor's rows, without OS, SDK, editor or container; a newer Aspire is ok" \
  'jq -e "(.checks | all(.part == \"machine\")) and (.checks | any(.name == \"git\")) and ([.checks[] | select(.name | startswith(\"aspire-\")) | [.name, .status, .detail]] == [[\"aspire-cli-version\", \"ok\", \"Aspire CLI 13.6.0 (latest 17.0.1)\"], [\"aspire-dev-certs\", \"fail\", \"HTTPS development certificate is not trusted (Run aspire certs trust.)\"], [\"aspire-dcp-connection\", \"warn\", \"DCP answered slowly\"], [\"aspire-installations\", \"warn\", \"2 aspire CLIs installed; PATH runs /opt/aspire-a/aspire\"]])" <<< $(data) >/dev/null'
dh doctor --only machine,net
t "doctor --only machine,net: both parts; aspire doctor without JSON is one skip row" \
  'has "^ok    git version" && has "^ok    redis-local " && ! has "hooks:" && has "^skip  aspire doctor \(its output is not JSON\)$"'
dh doctor --only nope
t "doctor --only takes machine, stack and net" '[[ $RC == 2 ]] && herr "--only takes machine, stack or net, or several joined by commas"'
dh doctor --ext redis-local --json
t "doctor --ext: only that system's row, logged in to; no VPN or host rows" \
  '[[ $RC == 0 ]] && jq -e "[.checks[] | [.name, .status, .part]] == [[\"redis-local\", \"ok\", \"net\"]]" <<< $(data) >/dev/null'
dh doctor --ext sql-dev
t "doctor --ext: a failing system exits 1 with its line" '[[ $RC == 1 && $OUT != *$'"'\\n'"'* ]] && has "^FAIL  sql-dev +192\.0\.2\.1:1433  unreachable$"'
dh doctor --ext nope
t "doctor --ext of an unknown system is not-found" '[[ $RC == 1 ]] && herr "no external system .nope."'
dh doctor --ext redis-local --only stack
t "doctor --ext takes no other part, --cached or --follow" '[[ $RC == 2 ]] && herr "usage: stackfork doctor --ext"'
dh doctor --only machine,stack --stack sample --json
t "doctor --json: each tool row has kind, its PATH entry and the version from --version; no other row has kind" \
  'jq -e --arg s $STUBS --arg d ${$(command -v dotnet):A:h} "([.checks[] | select(.kind == \"tool\") | .name] == [\"git\", \"dotnet\", \"aspire\", \"yarn\"]) and (.checks | all((.kind == \"tool\") == (.part == \"machine\" and (.name | IN(\"git\", \"dotnet\", \"aspire\", \"yarn\"))))) and (.checks[] | select(.name == \"aspire\") | .path == (\$s + \"/aspire\") and .version == \"17.0.1\") and (.checks[] | select(.name == \"yarn\") | .path == (\$s + \"/yarn\") and .version == \"1.22.22\" and .neededBy == [{kind: \"tools\", stack: \"sample\"}]) and (.checks[] | select(.name == \"dotnet\") | .path == (\$d + \"/dotnet\") and (.version | test(\"^[0-9]+[.][0-9]+\"))) and (.checks[] | select(.name == \"git\") | .neededBy == [{kind: \"stack\", stack: \"sample\"}])" <<< $(data) >/dev/null'
print -r -- '#!/bin/sh
echo "sfk-test-tool 3.1.4-beta.2 (build 7)"' > $STUBS/sfk-test-tool
print -r -- '#!/bin/sh
echo "sfk-test-broken: no" >&2; exit 1' > $STUBS/sfk-test-broken
print -r -- '#!/bin/sh' > $STUBS/sfk-test-noexec
chmod +x $STUBS/sfk-test-tool $STUBS/sfk-test-broken
cat > $S/services.jsonc <<'EOF'
{ "services": {
  "api": { "project": "api/api.csproj" },
  "web": { "yarn": "web" },
  "tool": { "command": "sfk-test-tool" },
  "broken": { "command": "sfk-test-broken" },
  "gone": { "command": "sfk-test-missing" },
  "noexec": { "command": "sfk-test-noexec" },
  "script": { "command": "./run.sh" },
  "admin": { "project": "api/admin.csproj" },
  "cache": { "image": "redis:7", "containerPorts": { "tcp": 6379 } }
} }
EOF
dh doctor --only machine --stack sample --json
TJ=$(data)
cp $TESTS/fixtures/aspire-doctor.json $CTL/aspire-doctor.json
dh doctor --only machine --stack sample --json
CJ=$(data)
rm $CTL/aspire-doctor.json
dh doctor --only machine --stack sample
rm $S/services.jsonc $STUBS/sfk-test-tool $STUBS/sfk-test-broken $STUBS/sfk-test-noexec
t "doctor: a stack with a container gets aspire doctor's container runtime row, a warning at most; no tool row for it" \
  'jq -e "([.checks[] | select(.name == \"aspire-docker\") | [.status, .detail]] == [[\"warn\", \"Docker: installed but not running (Start Docker daemon)\"]]) and (.checks | all(.name != \"docker\" and .name != \"redis:7\"))" <<< $CJ >/dev/null'
t "doctor --json: neededBy lists the AppHost, then each services.jsonc entry in its order, then stack.jsonc tools" \
  'jq -e "(.checks[] | select(.name == \"dotnet\") | .neededBy == [{kind: \"apphost\", stack: \"sample\"}, {kind: \"service\", name: \"api\", stack: \"sample\"}, {kind: \"service\", name: \"admin\", stack: \"sample\"}]) and (.checks[] | select(.name == \"yarn\") | .neededBy == [{kind: \"service\", name: \"web\", stack: \"sample\"}, {kind: \"tools\", stack: \"sample\"}])" <<< $TJ >/dev/null'
t "doctor --json: a services.jsonc command is a tool row; a path is not" \
  'jq -e --arg s $STUBS "(.checks[] | select(.name == \"sfk-test-tool\") | [.status, .path, .version, .neededBy] == [\"ok\", (\$s + \"/sfk-test-tool\"), \"3.1.4-beta.2\", [{kind: \"service\", name: \"tool\", stack: \"sample\"}]]) and (.checks | all(.name != \"./run.sh\"))" <<< $TJ >/dev/null'
t "doctor --json: a missing tool has no path or version; a broken one has its path; a file that can't run is not on PATH" \
  'jq -e --arg s $STUBS "(.checks[] | select(.name == \"sfk-test-missing\") | [.status, .path, .version] == [\"fail\", null, null]) and (.checks[] | select(.name == \"sfk-test-broken\") | [.status, .path, .version] == [\"fail\", (\$s + \"/sfk-test-broken\"), null]) and (.checks[] | select(.name == \"sfk-test-noexec\") | .path == null)" <<< $TJ >/dev/null'
t "doctor's text lines for tools are unchanged" \
  'has "^ok    sfk-test-tool 3\.1\.4-beta\.2 \(build 7\)$" && has "^FAIL  sfk-test-broken \(missing, or .sfk-test-broken --version. fails\)$" && has "^FAIL  sfk-test-missing \(missing, or .sfk-test-missing --version. fails\)$" && ! grep -qE "neededBy|/stubs/" <<< $OUT'

print "== ext"
dh ext
t "ext lists every external system with its kind and address, and no secrets" \
  '[[ $RC == 0 ]] && has "^sql-dev +sql +192\.0\.2\.1:1433$" && has "^redis-auth +redis +127\.0\.0\.1:[0-9]+$" && has "^pg-dev +postgres +192\.0\.2\.17:5433$" && has "^service-bus +service-bus +fake-bus\.invalid:5671$" && has "^mongo-dev +mongo " && has "^redis-bare +redis +redishost\.invalid:6379$" && has "^azurite +storage +127\.0\.0\.1:10000$" && has "^pg-server +postgres +192\.0\.2\.23:5434$" && has "^dev-quotes +service +http://127\.0\.0\.1:[0-9]+/$" && has "^stage-settings-api +service " && ! untoken <<< $OUT | grep -qiE "SECRET|password"'
t "ext skips an external environment without an http(s) url and never lists \"env\"" \
  'has "^local-quotes +service +http://192\.0\.2\.32:8081/$" && ! has "broker|^env-"'
dh ext local-broker
t "ext of an environment without an http(s) url: no such external system" '[[ $RC == 1 ]] && herr "no external system .local-broker."'
dh ext env-quotes
t "ext: \"env\" is no environment" '[[ $RC == 1 ]] && herr "no external system .env-quotes."'
dh ext sql-dev
t "ext <name> hides the connection string when its output isn't a terminal" \
  '[[ $RC == 0 ]] && has "^address     192\.0\.2\.1:1433$" && has "^connection  \(hidden: stackfork ext sql-dev --reveal, or --copy\)$" && ! grep -q SECRET <<< $OUT'
dh ext sql-dev --reveal
t "ext <name> --reveal prints it" 'has "^connection  Server=192\.0\.2\.1,1433;Database=Demo;User Id=sa;Password=SECRETPASS1;TrustServerCertificate=True$"'
X=(CLAUDECODE=1) dh ext dev-quotes
t "ext <name> of a service: URL, health path; the key hidden for an agent" \
  'has "^url         http://127\.0\.0\.1:[0-9]+/$" && has "^health      /health$" && ! has "^auth " && has "^key         \(hidden: " && ! grep -q SECRET <<< $OUT'
dh ext dev-quotes --reveal --json
t "ext <name> --reveal --json includes the key" 'jq -e ".apiKey == \"SECRETKEY14\" and .kind == \"service\" and (has(\"auth\") | not)" <<< $(data) >/dev/null'
dh ext stage-settings-api --json
t "ext --json without --reveal has no key" 'jq -e ".apiKey == null and .kind == \"service\"" <<< $(data) >/dev/null'
dh ext --reveal
t "ext --reveal lists each API key and connection string after its address" \
  '[[ $RC == 0 ]] && has "^dev-quotes +service +http://127\.0\.0\.1:[0-9]+/  SECRETKEY14$" && has "^sql-dev +sql +192\.0\.2\.1:1433  Server=192\.0\.2\.1,1433;Database=Demo;User Id=sa;Password=SECRETPASS1;TrustServerCertificate=True$" && has "^dev-gone-api +service +http://192\.0\.2\.22:8080/$"'
dh ext --reveal --json
t "ext --reveal --json lists the secrets too" 'jq -e "map(select(.name == \"dev-quotes\"))[0].apiKey == \"SECRETKEY14\" and map(select(.name == \"sql-dev\"))[0].connectionString != null" <<< $(data) >/dev/null'
dh ext nope
t "ext of an unknown name fails" '[[ $RC == 1 ]] && herr "no external system .nope."'
t "ext lists externals.jsonc as <env>-<svc>, a missing secret by name, never a value" \
  'dh ext; [[ $RC == 0 ]] && has "^dev-ledger +service +http://127\.0\.0\.1:[0-9]+/ledger/$" && has "^stage-ledger +service +http://127\.0\.0\.1:[0-9]+/ledger/  missing Secrets:ledger-stage$" && ! has "^Secrets:" && ! grep -q SECRET <<< $OUT'
dh ext dev-fn --reveal --json
FN_JSON=$(data)
dh ext; FN_LIST=$OUT
dh ext dev-fn
t "a {secret:} in a service's url or health stays unfilled in ext, ext <name> and --json, even with --reveal" \
  '[[ $FN_JSON != *SECRETKEY40* && $FN_LIST != *SECRETKEY40* && $OUT != *SECRETKEY40* ]] && jq -e ".url | endswith(\"/api?code={secret:fn-code}\")" <<< $FN_JSON >/dev/null && has "^health      /health\?code=\{secret:fn-code\}$"'
dh doctor
t "doctor checks a service's health on the filled URL and shows the unfilled one" \
  'has "^ok    dev-fn +http://127\.0\.0\.1:[0-9]+/api\?code=\{secret:fn-code\}  /health 200$" && ! grep -q SECRETKEY40 <<< $OUT'
dh ext stage-settings-api --reveal --json
t "ext: each environment of an externals.jsonc service with its own secret" \
  'jq -e ".apiKey == \"SECRETKEY31\" and (.url | endswith(\"/v2/\"))" <<< $(data) >/dev/null && dh ext dev-settings-api --reveal --json && jq -e ".apiKey == \"SECRETKEY26\"" <<< $(data) >/dev/null'
dh ext dev-odd-api
t "only {secret:} is expanded in externals.jsonc" '[[ $RC == 0 ]] && has "^url         http://127\.0\.0\.1:[0-9]+/\{cs:sql-dev\}/$" && ! grep -q SECRET <<< $OUT'
dh ext stage-ledger
t "ext <name> with a missing secret names it" '[[ $RC == 0 ]] && has "^key         missing Secrets:ledger-stage$"'
dh ext stage-ledger --reveal --json
t "ext --json: missing lists Secrets:<name>, the key stays null" 'jq -e ".missing == [\"Secrets:ledger-stage\"] and .apiKey == null" <<< $(data) >/dev/null'
dh ext stage-ledger --copy
t "ext --copy with a missing secret fails and names it" '[[ $RC == 1 ]] && herr "stage-ledger has no API key  missing Secrets:ledger-stage"'
dh ext --reveal
t "ext --reveal: the {secret:} values, and the secrets nothing references as Secrets:<name>" \
  'has "^dev-ledger +service +http://127\.0\.0\.1:[0-9]+/ledger/  SECRETKEY30$" && has "^Secrets:unused-token +secret +SECRETKEY32$" && ! has "^Secrets:ledger-dev"'
dh ext Secrets:unused-token --reveal --json
t "ext Secrets:<name> --reveal --json: kind secret, its value" 'jq -e ".kind == \"secret\" and .value == \"SECRETKEY32\"" <<< $(data) >/dev/null'
dh ext --secrets
t "ext --secrets: every Secrets name, referenced or not, no values" \
  '[[ $RC == 0 ]] && has "^Secrets:ledger-dev +secret$" && has "^Secrets:unused-token +secret$" && ! has "SECRETKEY"'
dh ext Secrets:ledger-dev --reveal --json
t "ext Secrets:<name> reads a secret a stack file references too" 'jq -e ".kind == \"secret\" and .value == \"SECRETKEY30\"" <<< $(data) >/dev/null'
cp $LS $TMP/Local.json && { printf '\xef\xbb\xbf'; cat $TMP/Local.json } > $LS
{ printf '\xef\xbb\xbf'; cat $SJ0 } > $SJ
dh ext sql-dev
cp $TMP/Local.json $LS && cp $SJ0 $SJ
t "a UTF-8 BOM (as Visual Studio on Windows saves) in secrets.jsonc and stack.jsonc is skipped" \
  '[[ $RC == 0 ]] && has "^address     192\.0\.2\.1:1433$"'
dh ext dev-nokey-api
t "ext <name> of a service without a key says so" '[[ $RC == 0 ]] && has "^key         \(none\)$"'
dh ext dev-nokey-api --copy
t "ext --copy of a service without a key fails" '[[ $RC == 1 ]] && herr "dev-nokey-api has no API key"'
mac && dh ext dev-quotes --copy
mac && t "ext --copy puts the key on the clipboard and prints no secret" \
  '[[ $RC == 0 && $(<$LOG/clipboard) == SECRETKEY14 ]] && has "^copied the API key of dev-quotes to the clipboard$" && ! grep -q SECRET <<< $OUT'

print "== new: validation, all-or-nothing"
for bad in ABC 101-DEMO 101_demo -101 101- 101--x 1234567890123456789012345 "101 x"; do
  dh new "$bad"
  t "new rejects id '$bad'" '[[ $RC == 2 ]] && (herr "invalid workspace id" || herr "unknown option")'
done
t "rejected ids created nothing" '[[ ! -e $R/.workspaces && ! -e $H/.stackfork/registry.json ]]'

mv $R/quotes/CLAUDE.local.md $TMP/cl.md
dh new 500
mv $TMP/cl.md $R/quotes/CLAUDE.local.md
t "a copy entry missing from main is skipped with a warning naming it; new finishes" \
  '[[ $RC == 0 ]] && has "^warning: quotes: .CLAUDE.local.md. from the stack.s copy list is not in $R/quotes, so it was not copied$" && [[ -f $R/.workspaces/500/workspace.json && ! -e $R/.workspaces/500/repos/quotes/CLAUDE.local.md ]]'
dh rm 500

dh new 501 --base quotes=no-such-branch
t "new fails when one repo's fetch fails" '[[ $RC == 1 ]] && herr "fetch origin no-such-branch"'
t "fetch failure rolls back folder and registry entry" '[[ ! -e $R/.workspaces/501 ]] && [[ $(jq -r ".workspaces | has(\"501\")" $H/.stackfork/registry.json) == false ]]'
t "fetch failure leaves no worktree" '[[ $(wt_list api | wc -l) -eq 1 && $(wt_list quotes | wc -l) -eq 1 && $(wt_list web | wc -l) -eq 1 ]]'

dh new 502 --base Nope=main
t "new rejects --base for an unknown repo" '[[ $RC == 1 ]] && herr "unknown repo .Nope." && [[ ! -e $R/.workspaces/502 ]]'
dh new 502 --base api
t "new rejects a malformed --base" '[[ $RC == 2 ]] && herr "takes <Folder>=<branch>"'

touch $CTL/yarn.fail
dh new 503
rm $CTL/yarn.fail
t "a failing setup command (yarn install) warns with its output, and new finishes" \
  '[[ $RC == 0 ]] && has "stub: yarn install failed" && has "^warning: web setup failed \(exit 1\): yarn install --frozen-lockfile$" && [[ -f $R/.workspaces/503/workspace.json ]]'
dh rm 503

touch $CTL/yarn.sleep
/usr/bin/python3 - $LOG/int.out $LOG/int.err $LOG/yarn.log <<EOF
import os, signal, subprocess, sys, time
env = {"HOME": "$H", "PATH": "$TPATH", "USER": "$USER", "TMPDIR": "$TMPDIR",
       "STACKFORK_TEST_LOG": "$LOG", "STACKFORK_TEST_CTL": "$CTL"}
out, err, ylog = sys.argv[1:4]
p = subprocess.Popen(["$BIN", "new", "504"], env=env, cwd="$T", stdout=open(out, "w"), stderr=open(err, "w"), start_new_session=True)
for _ in range(600):
    if os.path.exists(ylog) and "/504/" in open(ylog).read(): break
    time.sleep(0.1)
time.sleep(0.5)
os.killpg(p.pid, signal.SIGINT)   # what Ctrl+C does: SIGINT to the whole foreground group
try: rc = p.wait(30)
except subprocess.TimeoutExpired: p.kill(); rc = 99
open(out, "a").write(f"\nRC={rc}\n")
EOF
rm $CTL/yarn.sleep
OUT=$(<$LOG/int.out) ERR=$(<$LOG/int.err) RC=$(grep -o 'RC=.*' $LOG/int.out | cut -c4-)
t "Ctrl+C during yarn install: new exits 130 and rolls back" '[[ $RC == 130 ]] && herr "rolling back"'
t "Ctrl+C rollback left no folder, registry entry or worktree" \
  '[[ ! -e $R/.workspaces/504 ]] && [[ $(jq -r ".workspaces | has(\"504\")" $H/.stackfork/registry.json) == false ]] && [[ $(wt_list api | wc -l) -eq 1 && $(wt_list web | wc -l) -eq 1 ]]'

touch $CTL/wt.sleep
/usr/bin/python3 - <<EOF
import os, signal, subprocess, time
env = {"HOME": "$H", "PATH": "$TPATH", "USER": "$USER", "TMPDIR": "$TMPDIR",
       "STACKFORK_TEST_LOG": "$LOG", "STACKFORK_TEST_CTL": "$CTL"}
p = subprocess.Popen(["$BIN", "new", "506"], env=env, cwd="$T", stdout=open("$LOG/int2.out", "w"), stderr=open("$LOG/int2.err", "w"), start_new_session=True)
for _ in range(600):
    if os.path.exists("$CTL/wt.added"): break
    time.sleep(0.1)
os.kill(p.pid, signal.SIGINT)   # stackfork only: git has already created the worktree and exits 0 later
try: rc = p.wait(30)
except subprocess.TimeoutExpired: p.kill(); rc = 99
open("$LOG/int2.out", "a").write(f"\nRC={rc}\n")
EOF
rm -f $CTL/wt.sleep $CTL/wt.added
OUT=$(<$LOG/int2.out) ERR=$(<$LOG/int2.err) RC=$(grep -o 'RC=.*' $LOG/int2.out | cut -c4-)
t "interrupt right after a worktree add succeeded: that worktree is rolled back too" \
  '[[ $RC == 130 ]] && herr "interrupted" && [[ ! -e $R/.workspaces/506 && $(wt_list api | wc -l) -eq 1 ]] && ! git -C $R/api worktree list --porcelain | grep -q prunable'

rm -f $LOG/yarn.log $LOG/cp.log
touch $CTL/cp.fail
dh new 505
rm $CTL/cp.fail
t "copy falls back to a plain copy when the copy-on-write cp fails: node_modules arrives whole, then setup runs" \
  '[[ $RC == 0 ]] && grep -q "node_modules" $LOG/cp.log && cmp -s $R/web/node_modules/pkg/index.js $R/.workspaces/505/repos/web/node_modules/pkg/index.js && grep -q "^$R/.workspaces/505/repos/web|install --frozen-lockfile$" $LOG/yarn.log'
cp $H/.stackfork/config.json $TMP/config.json && jq 'del(.agent)' $TMP/config.json > $H/.stackfork/config.json
dh new 509
cp $TMP/config.json $H/.stackfork/config.json
t "without \"agent\" in config.json new writes no .claude folder" '[[ $RC == 0 && -f $R/.workspaces/509/workspace.json && ! -e $R/.workspaces/509/.claude ]]'
dh rm 509
: > $LOG/hooks.log
dh rm 505
t "rm of a fresh clean workspace works" '[[ $RC == 0 && ! -e $R/.workspaces/505 ]]'
t "rm of a workspace that was never up (no hooks.done) runs no rm hook" '[[ ! -s $LOG/hooks.log ]]'

jq '.repos[0].setup = ["hookstub setup", "echo setup-out; exit 5", "hookstub setup-after"]
  | .hooks = (["hookstub rm", "printf \"%s|%s|%s|%s\\n\" \"{workspace}\" \"{-workspace}\" \"{-ws}\" \"{cfg:repos:root}\" >> \"$STACKFORK_TEST_LOG/tokens.log\"",
      "echo rm-out; echo rm-err >&2; exit 3", "echo {cfg:Nope:Key}", "hookstub rm-last"] | to_entries | map({when: "quotes=\(.key)", up: "true", rm: .value}))
  | .hooks += [{when: "quotes=up-only", up: "hookstub up"}, {when: "quotes=not-done", up: "true", rm: "hookstub rm-not-done"}]' $SJ0 > $SJ
: > $LOG/hooks.log; : > $LOG/hookstack.log; rm -f $LOG/tokens.log
dh new 507
mkdir -p $H/.stackfork/run/507 && print -l quotes=0 quotes=1 quotes=2 quotes=3 quotes=4 quotes=up-only > $H/.stackfork/run/507/hooks.done
P507=$(jq '.workspaces["507"].portStart' $H/.stackfork/registry.json)
t "setup runs in the worktree after its copy files, with the workspace's id, root, ports and local settings" \
  '[[ $RC == 0 && $(head -n 1 $LOG/hooks.log) == "setup|507|$R/.workspaces/507|$P507|unset|$LS|$R/.workspaces/507/repos/api" ]]'
t "setup gets the stack's name in STACKFORK_STACK" '[[ $(head -n 1 $LOG/hookstack.log) == sample ]]'
t "a failing setup command prints its output and a warning, and new goes on with the next one and finishes" \
  'has "^setup-out$" && has "^warning: api setup failed \(exit 5\): echo setup-out" && grep -q "^setup-after|507|" $LOG/hooks.log && [[ -f $R/.workspaces/507/workspace.json ]]'
: > $LOG/hooks.log
dh rm 507
t "rm runs the rm hooks in the snapshot, without STACKFORK_APPHOST_DIR when it has no AppHost folder" \
  '[[ $RC == 0 && $(head -n 1 $LOG/hooks.log) == "rm|507|$R/.workspaces/507|$P507|unset|$LS|$H/.stackfork/run/507" ]]'
t "rm runs only the rm of hooks listed in hooks.done, in stack.jsonc order" \
  '[[ $(cut -d"|" -f1 $LOG/hooks.log | tr "\n" " ") == "rm rm-last " ]] && [[ ! -e $H/.stackfork/run/507 ]]'
t "hook tokens: {workspace}, {-workspace}, {-ws} and {cfg:<key>} from secrets.jsonc, keys in any case" \
  '[[ $(<$LOG/tokens.log) == "507|-507|-ws-507|/must/lose/to/the/workspace" ]]'
t "a failing rm hook prints its output and a warning, and rm goes on with the next hook and finishes" \
  'has "^rm-out$" && has "^rm-err$" && has "^warning: rm hook failed \(exit 3\): echo rm-out" && grep -q "^rm-last|507|" $LOG/hooks.log && [[ ! -e $R/.workspaces/507 ]]'
t "a hook naming a {cfg:} key that secrets.jsonc lacks is skipped with a warning" \
  'has "^warning: rm hook skipped \(no Nope:Key in $S/secrets.jsonc or $S/personal.jsonc\): echo \{cfg:Nope:Key\}$" && ! has "^\{cfg|^Nope"'

jq '.repos[2].setup = ["touch \"$STACKFORK_TEST_CTL/setup.started\"; sleep 30"]' $SJ0 > $SJ
/usr/bin/python3 - <<EOF
import os, signal, subprocess, time
env = {"HOME": "$H", "PATH": "$TPATH", "USER": "$USER", "TMPDIR": "$TMPDIR",
       "STACKFORK_TEST_LOG": "$LOG", "STACKFORK_TEST_CTL": "$CTL"}
p = subprocess.Popen(["$BIN", "new", "508"], env=env, cwd="$T", stdout=open("$LOG/int3.out", "w"), stderr=open("$LOG/int3.err", "w"), start_new_session=True)
for _ in range(600):
    if os.path.exists("$CTL/setup.started"): break
    time.sleep(0.1)
os.killpg(p.pid, signal.SIGINT)
try: rc = p.wait(30)
except subprocess.TimeoutExpired: p.kill(); rc = 99
open("$LOG/int3.out", "a").write(f"\nRC={rc}\n")
EOF
rm -f $CTL/setup.started
cp $SJ0 $SJ
OUT=$(<$LOG/int3.out) ERR=$(<$LOG/int3.err) RC=$(grep -o 'RC=.*' $LOG/int3.out | cut -c4-)
t "Ctrl+C during the last repo's setup: new exits 130 and rolls back" \
  '[[ $RC == 130 ]] && herr "rolling back" && [[ ! -e $R/.workspaces/508 && $(wt_list api | wc -l) -eq 1 ]] && [[ $(jq -r ".workspaces | has(\"508\")" $H/.stackfork/registry.json) == false ]]'

print "== new: happy path"
rm -f $LOG/yarn.log $LOG/cp.log
dh new 101-demo --base quotes=release
t "new 101-demo exits 0" '[[ $RC == 0 ]]'
t "new prints the port window" 'has "^101-demo: ports 23000-23099$"'
t "new does not warn about a missing installed stackfork" '! has "warning:"'
t "new runs no network check: no external system, VPN or doctor line" '! has "sql-dev|VPN|^ok |^FAIL|doctor"'
t "worktrees are detached at the freshly fetched origin/<base>" \
  '[[ $(git -C $WS/repos/api rev-parse HEAD) == $(sha_of api development) && $(git -C $WS/repos/web rev-parse HEAD) == $(sha_of web dev) ]] && ! git -C $WS/repos/api symbolic-ref -q HEAD >/dev/null'
t "--base quotes=release is honoured" '[[ $(git -C $WS/repos/quotes rev-parse HEAD) == $(sha_of quotes release) ]]'
t "worktrees are registered in the main checkouts" 'wt_list api | grep -qx $WS/repos/api && wt_list quotes | grep -qx $WS/repos/quotes'
t "copy files land at the same relative path" \
  'cmp -s $R/api/docs/CLAUDE.local.md $WS/repos/api/docs/CLAUDE.local.md && cmp -s $R/quotes/CLAUDE.local.md $WS/repos/quotes/CLAUDE.local.md && cmp -s $R/web/CLAUDE.local.md $WS/repos/web/CLAUDE.local.md'
t "copy brings node_modules from main, then setup runs yarn install --frozen-lockfile in the worktree" \
  'cmp -s $R/web/node_modules/pkg/index.js $WS/repos/web/node_modules/pkg/index.js && [[ $(grep install $LOG/yarn.log) == "$WS/repos/web|install --frozen-lockfile" && -f $WS/repos/web/node_modules/.yarn-stub ]]'
mac && t "copy uses a copy-on-write cp -c -R on macOS" 'grep -qx -- "-c -R $R/web/node_modules $WS/repos/web/node_modules" $LOG/cp.log'
t "worktrees are clean after new (copied files are ignored)" \
  '[[ -z $(git -C $WS/repos/api status --porcelain) && -z $(git -C $WS/repos/quotes status --porcelain) && -z $(git -C $WS/repos/web status --porcelain) ]]'
t "workspace.json matches the README: repos keyed by folder, no port window (the registry has it)" \
  'jq -e --arg ws $WS --arg st $SNAP "keys == [\"created\",\"id\",\"repos\",\"root\",\"stack\"] and .id == \"101-demo\" and .root == \$ws and .stack == \$st and (.created | test(\"^20[0-9-]+T[0-9:]+Z$\")) and .repos == {api: {folder: \"api\", base: \"development\", path: \"repos/api\"}, quotes: {folder: \"quotes\", base: \"release\", path: \"repos/quotes\"}, web: {folder: \"web\", base: \"dev\", path: \"repos/web\"}}" $WS/workspace.json >/dev/null'
t "new creates no branch in any repo" '[[ -z $(git -C $R/api branch --list "*101*") && -z $(git -C $R/quotes branch --list "*101*") && -z $(git -C $R/web branch --list "*101*") ]]'
t "registry.json entry {stack, root, portStart, created}" \
  'jq -e --arg ws $WS ".workspaces[\"101-demo\"] | (keys == [\"created\",\"portStart\",\"root\",\"stack\"]) and .stack == \"sample\" and .root == \$ws and .portStart == 23000" $H/.stackfork/registry.json >/dev/null'
t "<id>.code-workspace lists the workspace root and repos/<Folder>" \
  '[[ $(jq -c .folders $WS/101-demo.code-workspace) == "[{\"name\":\"101-demo\",\"path\":\".\"},{\"path\":\"repos/api\"},{\"path\":\"repos/quotes\"},{\"path\":\"repos/web\"}]" ]]'
t "new writes no CLAUDE.md (there is no workspace template)" '[[ ! -e $WS/CLAUDE.md ]]'
ASPIRE_DENY=(mcp__aspire__{list_resources,list_console_logs,list_structured_logs,list_traces,list_trace_structured_logs,execute_resource_command,select_apphost,list_apphosts})
stack_deny() { local e; { for e in $(ls -A $S); do if [[ -d $S/$e ]]; then print -r -- "~/src/Sample.Stack/$e/**"; elif [[ $e != (stack|services|externals|secrets|personal|secrets.example).jsonc ]]; then print -r -- "~/src/Sample.Stack/$e"; fi; done } | LC_ALL=C sort | while read -r r; do print -r -- "Edit($r)"; print -r -- "Write($r)"; done }
EXPECTED_DENY=$({ for d in "~/src/api" "~/src/quotes" "~/src/web"; do for tool in Edit Write; do print -r -- "$tool($d/**)"; done; done; stack_deny; for d in "~/.stackfork" "~/src/.workspaces/101-demo/.claude" "/$PKGDIR" "~/.claude/skills/stackfork" "~/.claude/skills/stackfork-init"; do for tool in Edit Write; do print -r -- "$tool($d/**)"; done; done; print -r -- "Read(~/src/Sample.Stack/secrets.jsonc)"; print -r -- "Read(~/.stackfork/ui/**)"; for b in sfk stackfork; do for c in "stacks add" "stacks rm" "modules enable" "modules disable" "settings set" ui; do print -r -- "Bash($b $c:*)"; print -r -- "Bash($b -* $c*)"; done; done; for tool in $ASPIRE_DENY; do print $tool; done } | jq -R . | jq -sc .)
t "settings.local.json denies Edit/Write on main checkouts, the stack but its six core files, the hub, the workspace's .claude, the package and the skill links; Read on secrets.jsonc and the UI token; the human-only commands; and the Aspire MCP's 8 stack tools" '[[ $(jq -c .permissions.deny $WS/.claude/settings.local.json) == $EXPECTED_DENY ]] && ! jq -r ".permissions.deny[]" $WS/.claude/settings.local.json | grep -q "stack.jsonc"'
t "settings.local.json hooks: exec form (command + args), absolute node and dist/cli.js, no npm shim; require-branch, block-main-checkout on Bash, PowerShell, Monitor and run_in_terminal, session-start" \
  '[[ $(jq -c .hooks $WS/.claude/settings.local.json) == $(jq -nc --arg e $NODE --arg c $CLI "{PreToolUse: [{matcher: \"Edit|Write|MultiEdit|NotebookEdit\", hooks: [{type: \"command\", command: \$e, args: [\$c, \"hook\", \"require-branch\"]}]}, {matcher: \"Bash|PowerShell|Monitor|mcp__terminal__run_in_terminal\", hooks: [{type: \"command\", command: \$e, args: [\$c, \"hook\", \"block-main-checkout\"]}]}], SessionStart: [{hooks: [{type: \"command\", command: \$e, args: [\$c, \"hook\", \"session-start\"]}]}]}") ]]'
t "settings.local.json env sets STACKFORK_WS to the workspace id" '[[ $(jq -c .env $WS/.claude/settings.local.json) == "{\"STACKFORK_WS\":\"101-demo\"}" ]]'
t "settings.local.json has nothing else" '[[ $(jq -c "keys" $WS/.claude/settings.local.json) == "[\"env\",\"hooks\",\"permissions\"]" ]]'
dh new 101-demo
t "new on an existing id fails and leaves the workspace alone" '[[ $RC == 1 ]] && herr "already exists" && [[ -f $WS/workspace.json && -d $WS/repos/api ]]'

dh new 102 --base QUOTES=release --base api=development
t "second workspace gets window 23100" '[[ $RC == 0 ]] && jq -e ".workspaces[\"102\"].portStart == 23100" $H/.stackfork/registry.json >/dev/null'
t "--base takes the repo folder in any case" '[[ $(jq -r .repos.quotes.base $WS1/workspace.json) == release && $(git -C $WS1/repos/quotes rev-parse HEAD) == $(sha_of quotes release) ]]'

dhbg() { ( cd $T && exec env -i HOME=$H PATH=$TPATH USER=$USER TMPDIR=$TMPDIR STACKFORK_TEST_LOG=$LOG STACKFORK_TEST_CTL=$CTL $BIN "$@" ) }
dhbg new 600 >$LOG/c600.out 2>&1 & p1=$!
dhbg new 601 >$LOG/c601.out 2>&1 & p2=$!
wait $p1; r1=$?; wait $p2; r2=$?
t "two concurrent 'new' runs both succeed" '[[ $r1 == 0 && $r2 == 0 ]]'
t "concurrent 'new' runs get distinct windows (23200, 23300)" \
  '[[ "$(jq -r "[.workspaces[\"600\",\"601\"] | .portStart] | sort | join(\" \")" $H/.stackfork/registry.json)" == "23200 23300" ]]'
dh rm 600; dh rm 601
t "rm 600 and 601" '[[ ! -e $R/.workspaces/600 && ! -e $R/.workspaces/601 ]] && [[ $(jq -r ".workspaces | keys | join(\" \")" $H/.stackfork/registry.json) == "101-demo 102" ]]'

print "== up / down"
: > $LOG/aspire.log; : > $LOG/hooks.log
dh up 101-demo
t "up exits 0" '[[ $RC == 0 ]]'
t "up runs aspire start --isolated on the snapshot AppHost" \
  'grep -qx "start --isolated --apphost $SNAP/Sample.Stack.AppHost --non-interactive --nologo" $LOG/aspire.log'
t "up runs no hook (the AppHost makes what a workspace needs)" '[[ ! -s $LOG/hooks.log ]]'
t "up passes the workspace's targets.json in STACKFORK_TARGETS" '[[ $(lastlog targets-env) == $WS/targets.json ]]'
t "up prints the dashboard URL from aspire ps; no app line when no service has a home" 'has "^dashboard  https://localhost:17201/login\?t=tok1$" && ! has "^app "'
t "snapshot has the stack's files" '[[ -f $SNAP/Sample.Stack.AppHost/AppHost.cs && -f $SNAP/Sample.Stack.AppHost/appsettings.json && -f $SNAP/Sample.Stack.AppHost/Properties/launchSettings.json && -f $SNAP/docs/old/notes.md && -f $SNAP/README.md && -f $SNAP/.gitignore ]]'
t "snapshot skips .git bin obj node_modules .aspire .vs .playwright-cli secrets.jsonc" \
  '[[ ! -e $SNAP/.git && ! -e $SNAP/Sample.Stack.AppHost/bin && ! -e $SNAP/Sample.Stack.AppHost/obj && ! -e $SNAP/node_modules && ! -e $SNAP/.aspire && ! -e $SNAP/.vs && ! -e $SNAP/.playwright-cli && ! -e $SNAP/scripts/bin && ! -e $SNAP/secrets.jsonc ]]'
t "appsettings.Workspace.json is generated (Contract 3, ReposRoot, no Root), not the original's leftover" \
  '[[ $(jq -c . $SNAP/Sample.Stack.AppHost/appsettings.Workspace.json) == $(jq -nc --arg ls $S/secrets.jsonc --arg pf $S/personal.jsonc --arg rr $WS/repos --arg tf $WS/targets.json "{Workspace: {Contract: 3, Name: \"101-demo\", PortStart: 23000, ReposRoot: \$rr, Secrets: \$ls, Personal: \$pf, Targets: \$tf}, ASPIRE_PROXYLESS_ENDPOINT_PORT_RANGE: \"23010-23099\"}") ]]'
CFG=$($NODE $TESTS/helper.mjs config $SNAP/Sample.Stack.AppHost 2>&1)
t "the stack's config load order binds the workspace (workspace values beat secrets.jsonc)" \
  '[[ $CFG == *"Contract=3"*"Name=101-demo"*"PortStart=23000"*"ReposRoot=$WS/repos"*"Range=23010-23099"*"FromLocal=UseDevelopmentStorage=true" ]]'
t "the stack's start left hooks.done in the snapshot" '[[ $(<$SNAP/hooks.done) == quotes=local ]]'

jq '.hooks[0].up = "hookstub up"' $SJ0 > $SJ
: > $LOG/aspire.log; : > $LOG/hooks.log
dh up 102
cp $SJ0 $SJ
t "a hook's up is the AppHost's: the CLI's up starts the stack and runs no hook" \
  '[[ $RC == 0 && ! -s $LOG/hooks.log ]] && grep -q "^start --isolated --apphost $H/.stackfork/run/102/" $LOG/aspire.log'
dh down 102

: > $LOG/aspire.log
print 'changed' >> $S/README.md
cp $WS/.claude/settings.local.json $TMP/settings.json
jq '.hooks[][].hooks[] |= (.command = "/gone/bin/node" | .args[0] = "/gone/stackfork/dist/cli.js")' $TMP/settings.json > $WS/.claude/settings.local.json
C=$WS/repos/api dh up
t "up (even while running) points hooks whose node and package have moved at this node and cli.js" \
  '[[ $(jq -Sc . $WS/.claude/settings.local.json) == $(jq -Sc . $TMP/settings.json) ]]'
jq '.permissions.deny |= (map(select(startswith("mcp__aspire") | not)) | .[:1] + ["mcp__aspire"] + .[1:] + ["mcp__aspire__list_traces"])' $TMP/settings.json > $WS/.claude/settings.local.json
C=$WS/repos/api dh up
t "up rewrites an older CLI's deny list whole (the whole mcp__aspire becomes the stack tools)" \
  '[[ $(jq -c .permissions.deny $WS/.claude/settings.local.json) == $(jq -c .permissions.deny $TMP/settings.json) ]]'
jq '.permissions.deny |= (map(select(test("^(Edit|Write)\\(~/src/Sample.Stack/") | not)) | .[:6] + ["Edit(~/src/Sample.Stack/**)", "Write(~/src/Sample.Stack/**)"] + .[6:])' $TMP/settings.json > $WS/.claude/settings.local.json
C=$WS/repos/api dh up
t "up replaces an older CLI's deny of the whole stack folder with today's list" \
  '[[ $(jq -c .permissions.deny $WS/.claude/settings.local.json) == $(jq -c .permissions.deny $TMP/settings.json) ]]'
jq '.permissions.allow = ["Bash(sfk ls:*)", "Bash(npm test:*)"] | .permissions.ask = ["Bash(git push:*)"] | .permissions.deny += ["Bash(rm -rf:*)"]' $TMP/settings.json > $WS/.claude/settings.local.json
C=$WS/repos/api dh up
t "up keeps allow and ask rules and drops a deny rule added by hand" \
  '[[ $(jq -Sc . $WS/.claude/settings.local.json) == $(jq -Sc ".permissions.allow = [\"Bash(sfk ls:*)\", \"Bash(npm test:*)\"] | .permissions.ask = [\"Bash(git push:*)\"]" $TMP/settings.json) ]]'
cp $TMP/settings.json $WS/.claude/settings.local.json
t "up from inside the workspace while running: says so, prints URLs, starts nothing" \
  '[[ $RC == 0 ]] && has "already running" && has "^dashboard  https://localhost:17201/login\?t=tok1$" && ! grep -q "^start" $LOG/aspire.log'
t "up while running did not refresh the snapshot" '! grep -q changed $SNAP/README.md'
hook_field() { jq -r "[.hooks[][].hooks[].$1] | unique | join(\" \")" $WS/.claude/settings.local.json }
# Homebrew's /opt/homebrew/bin/node is a link to a versioned folder that 'brew upgrade' deletes
rm -rf $T/nodebin && mkdir -p $T/nodebin && ln -s $NODE $T/nodebin/node
X=(PATH=$T/nodebin:$TPATH) dh up 101-demo
t "the hooks' node is the PATH entry that leads to the running node, not the folder it links to" '[[ $RC == 0 && $(hook_field command) == $T/nodebin/node ]]'
NPX_PKG=$T/npx/_npx/0a1b2c3d/node_modules/stackfork
rm -rf $T/npx && mkdir -p ${NPX_PKG:h} && cp -R $T/pkg/package $NPX_PKG
( cd $T && exec env -i HOME=$H PATH=$TPATH STACKFORK_TEST_LOG=$LOG STACKFORK_TEST_CTL=$CTL $NODE $NPX_PKG/dist/cli.js up 101-demo ) >$LOG/.out 2>$LOG/.err
RC=$? OUT=$(<$LOG/.out) ERR=$(<$LOG/.err)
t "up run from the npx cache warns that the hooks now point into it" \
  '[[ $RC == 0 && $(hook_field "args[0]") == $NPX_PKG/dist/cli.js ]] && has "^warning: hooks point into the npx cache; npm i -g stackfork and run stackfork up 101-demo$"'
dh up 101-demo
t "up from the installed package points them back, without the warning" '[[ $RC == 0 && $(hook_field command) == $NODE && $(hook_field "args[0]") == $CLI ]] && ! has warning'

X=(STACKFORK_WS=101-demo) dh down
t "down (STACKFORK_WS) runs aspire stop on the snapshot AppHost" '[[ $RC == 0 ]] && grep -qx "stop --apphost $SNAP/Sample.Stack.AppHost --non-interactive --nologo" $LOG/aspire.log'
dh down 101-demo
t "down when stopped says so" '[[ $RC == 0 ]] && has "is not running"'

touch $CTL/ps.fail
dh up 101-demo
rm $CTL/ps.fail
t "up when aspire ps fails: error, nothing started" '[[ $RC == 1 ]] && herr "aspire ps. failed" && ! grep -q "^start" $LOG/aspire.log'
touch $CTL/start.fail
dh up 101-demo
rm $CTL/start.fail
t "up when aspire start fails: exit 1 with the reason" '[[ $RC == 1 ]] && herr "aspire start failed \(exit 4\)"'
zmodload zsh/datetime
gone() { for i in {1..30}; do ps -p ${(j:,:)@} >/dev/null || return 0; sleep 0.1; done; return 1 }
: > $LOG/aspire.log; : > $CTL/follow.pids; touch $CTL/follow.delay
S0=$EPOCHREALTIME; dh up 101-demo; S1=$EPOCHREALTIME
rm $CTL/follow.delay
FOLLOWERS=(${(f)"$(<$CTL/follow.pids)"})
t "up waits on aspire ps --follow until it prints the stack's line, then stops it" \
  '[[ $RC == 0 ]] && has "^dashboard  https://" && grep -qx "ps --format Json --follow --non-interactive --nologo" $LOG/aspire.log && (( S1 - S0 >= 1 && S1 - S0 < 3 )) && [[ ${#FOLLOWERS} == 1 ]] && gone $FOLLOWERS'
dh down 101-demo
: > $CTL/follow.pids; touch $CTL/start.unlisted
S0=$EPOCHREALTIME; dh up 101-demo; S1=$EPOCHREALTIME
rm $CTL/start.unlisted
FOLLOWERS=(${(f)"$(<$CTL/follow.pids)"})
t "up whose stack aspire ps --follow never lists warns after 10 s and stops the follower" \
  '[[ $RC == 0 ]] && has "^started, but .aspire ps. doesn.t list it yet" && ! has "^dashboard" && (( S1 - S0 >= 10 && S1 - S0 < 13 )) && [[ ${#FOLLOWERS} == 1 ]] && gone $FOLLOWERS'
dh down 101-demo
touch $CTL/follow.fail
dh up 101-demo
rm $CTL/follow.fail
t "up whose aspire ps --follow dies polls aspire ps instead" '[[ $RC == 0 ]] && has "^dashboard  https://" && ! has "^started, but"'
dh down 101-demo

mkdir -p $SNAP/Sample.Stack.AppHost/bin/Debug $SNAP/Sample.Stack.AppHost/obj $SNAP/node_modules/y
print 'snapshot build' > $SNAP/Sample.Stack.AppHost/bin/Debug/Sample.Stack.AppHost.dll
print '{}' > $SNAP/Sample.Stack.AppHost/obj/project.assets.json
print 'y' > $SNAP/node_modules/y/index.js
print 'stale' > $SNAP/stale.txt
mkdir -p $SNAP/stale-dir/deep && print 'x' > $SNAP/stale-dir/deep/x
rm -rf $S/docs/old; rm $S/docs/gone.md
rm $S/swap-to-dir && mkdir $S/swap-to-dir && print 'inner' > $S/swap-to-dir/inner
rm -rf $S/swap-to-file && print 'now a file' > $S/swap-to-file
print 'new file' > $S/Sample.Stack.AppHost/New.cs
sleep 1; print 'var builder = DistributedApplication.CreateBuilder(args); // v2' > $S/Sample.Stack.AppHost/AppHost.cs
dh up 101-demo
t "second up mirrors: files dropped from the original are deleted" '[[ $RC == 0 && ! -e $SNAP/docs/old && ! -e $SNAP/docs/gone.md && ! -e $SNAP/stale.txt && ! -e $SNAP/stale-dir ]]'
t "second up mirrors: new and changed files are copied" '[[ -f $SNAP/Sample.Stack.AppHost/New.cs ]] && cmp -s $S/Sample.Stack.AppHost/AppHost.cs $SNAP/Sample.Stack.AppHost/AppHost.cs && grep -q changed $SNAP/README.md'
t "second up mirrors a file that became a folder and a folder that became a file" \
  '[[ -f $SNAP/swap-to-dir/inner && -f $SNAP/swap-to-file && $(<$SNAP/swap-to-file) == "now a file" ]]'
t "second up keeps the snapshot's own bin, obj and node_modules" \
  '[[ $(<$SNAP/Sample.Stack.AppHost/bin/Debug/Sample.Stack.AppHost.dll) == "snapshot build" && -f $SNAP/Sample.Stack.AppHost/obj/project.assets.json && -f $SNAP/node_modules/y/index.js ]]'
t "second up reports what it copied and removed" 'has "^snapshot $SNAP: [0-9]+ copied, 4 removed$"'
: > $LOG/hooks.log
dh up
t "up with nothing resolved fails" '[[ $RC == 2 ]] && herr "no workspace resolved"'
: > $LOG/aspire.log
mv $CTL/hooks.done $TMP/hooks.done
dh up main
t "up main starts the main AppHost: no snapshot, not --isolated" \
  '[[ $RC == 0 ]] && grep -qx "start --apphost $S/Sample.Stack.AppHost --non-interactive --nologo" $LOG/aspire.log && has "^dashboard  https://"'
t "up main passes main's targets file, by registry name in the hub, in STACKFORK_TARGETS" '[[ $(lastlog targets-env) == $H/.stackfork/targets/sample.json ]]'
X=(STACKFORK_WS=main) dh up
t "STACKFORK_WS=main up finds main running and starts nothing" '[[ $RC == 0 ]] && has "^main is already running" && [[ $(grep -c "^start" $LOG/aspire.log) == 1 ]]'
dh down main
t "down main runs aspire stop on the main AppHost" '[[ $RC == 0 ]] && grep -qx "stop --apphost $S/Sample.Stack.AppHost --non-interactive --nologo" $LOG/aspire.log'
mv $TMP/hooks.done $CTL/hooks.done
dh rm main
t "rm main refuses, and no command here ran a hook" '[[ $RC == 2 && ! -s $LOG/hooks.log ]] && herr "invalid workspace id .main."'
dh down
t "down with nothing resolved fails" '[[ $RC == 2 ]] && herr "no workspace resolved"'

print "== ls"
cat > $CTL/ps.json <<EOF
[
  {"appHostPath": "$S/Sample.Stack.AppHost/Sample.Stack.AppHost.csproj", "status": "Running", "dashboardUrl": "https://localhost:17196/login?t=maintok", "appHostPid": 60370},
  {"appHostPath": "$SNAP/Sample.Stack.AppHost/Sample.Stack.AppHost.csproj", "status": "Running", "dashboardUrl": "https://localhost:17201/login?t=wstok", "appHostPid": 50001},
  {"appHostPath": "$H/.stackfork/run/777/Sample.Stack.AppHost/Sample.Stack.AppHost.csproj", "status": "Running", "dashboardUrl": "https://localhost:17300/login?t=orphantok", "appHostPid": 50002},
  {"appHostPath": "/Users/someone/src/Other/Other.AppHost/Other.AppHost.csproj", "status": "Running", "dashboardUrl": "https://localhost:17400/login", "appHostPid": 1234}
]
EOF
mkdir -p $H/.stackfork/run/777/Sample.Stack.AppHost
dh ls --json
t "ls --json: rows main, 101-demo, 102, 777 in that order" '[[ $RC == 0 && $(jq -c "[.[].id]" <<< $(data)) == "[\"main\",\"101-demo\",\"102\",\"777\"]" ]]'
t "ls --json: every row has the README fields" \
  'jq -e "all(.[]; has(\"id\") and has(\"state\") and has(\"dashboardUrl\") and has(\"apps\") and has(\"portStart\") and has(\"portEnd\") and has(\"root\") and has(\"appHost\") and has(\"pid\") and has(\"branches\"))" <<< $(data) >/dev/null'
t "ls --json: main running with its dashboard, no apps without services.jsonc, branch off base" \
  'jq -e --arg ah $S/Sample.Stack.AppHost ".[0] | .state == \"running\" and .dashboardUrl == \"https://localhost:17196/login?t=maintok\" and .apps == [] and .pid == 60370 and .appHost == \$ah and .branches == {api: \"feature/main-work\"}" <<< $(data) >/dev/null'
t "ls --json: 101-demo running with its window and appHost" \
  'jq -e --arg ws $WS --arg ah $SNAP/Sample.Stack.AppHost ".[1] | .state == \"running\" and .dashboardUrl == \"https://localhost:17201/login?t=wstok\" and .apps == [] and .portStart == 23000 and .portEnd == 23099 and .root == \$ws and .appHost == \$ah and .pid == 50001 and .branches == {}" <<< $(data) >/dev/null'
t "ls --json: 102 stopped" 'jq -e ".[2] | .state == \"stopped\" and .dashboardUrl == null and .portStart == 23100 and .portEnd == 23199" <<< $(data) >/dev/null'
t "ls --json: unregistered running snapshot is an orphan; other AppHosts ignored" \
  'jq -e ".[3] | .state == \"orphan\" and .pid == 50002" <<< $(data) >/dev/null && ! grep -q Other <<< $(data)'
dh ls --running --json
t "ls --running drops stopped stacks only" '[[ $RC == 0 && $(jq -c "[.[].id]" <<< $(data)) == "[\"main\",\"101-demo\",\"777\"]" ]]'
dh ls
t "ls (text): main first, then workspaces with ports, orphan last" \
  '[[ $RC == 0 ]] && [[ ${${(f)OUT}[1]} == main* ]] && has "^main +running +main ports$" && has "^101-demo +running +ports 23000-23099$" && has "^102 +stopped +ports 23100-23199$" && has "^777 +orphan$" && has "^  dashboard +https://localhost:17196/login\?t=maintok$" && has "^  branches +api feature/main-work$"'
touch $CTL/ps.fail
dh ls --json
t "ls when aspire ps fails: warns, shows everything stopped, exits 0" \
  '[[ $RC == 0 ]] && ev ".type == \"warning\" and .code == \"aspire-failed\"" && [[ $(jq -c "[.[].state] | unique" <<< $(data)) == "[\"stopped\"]" ]]'
rm $CTL/ps.fail

print "== ls <id>, url"
jq -n '{resources: [
  {name: "web-abcd", displayName: "web", resourceType: "Executable", state: "Running", healthStatus: "Healthy",
   urls: [{name: "http", url: "http://localhost:23000/new", isInternal: false}],
   properties: {"target.api": "local", "target.log-level": "quiet", "executable.pid": "123"}, environment: {X: "do-not-print"},
   commands: {restart: {displayName: "Restart", state: "Enabled"}, stop: {displayName: "Stop", state: "Enabled"}, start: {displayName: "Start", state: "Hidden"},
     "switch-api": {displayName: "Switch api target (dev)", state: "Enabled", argumentInputs: [{name: "value", inputType: "Choice", options: {dev: "dev", local: "local"}}]}}},
  {name: "api-efgh", displayName: "api", state: "Running", healthStatus: "Healthy", relationships: [{type: "Parent", resourceName: "web-abcd"}],
   urls: [{name: "http", url: "http://localhost:23002/swagger"}, {name: "https", url: "https://localhost:23001/swagger"}],
   properties: [{name: "target.quotes", value: "local"}, {name: "project.path", value: "/x"}]},
  {name: "quotes-ijkl", displayName: "quotes", state: "NotStarted", urls: [], properties: {}, relationships: [{type: "Parent", resourceName: "workers"}],
   commands: {start: {displayName: "Start", state: "Enabled"}, "switch-db": {displayName: "Switch db target (dev)", state: "Enabled", argumentInputs: [{name: "value", options: {dev: "dev", stage: "stage"}}]}}},
  {name: "workers", displayName: "workers", resourceType: "Group", state: "Active", urls: [], properties: {}}]}' > $CTL/describe.json
: > $LOG/aspire.log
dh ls 101-demo
t "ls <id> calls aspire describe --format Json on the snapshot AppHost" \
  'grep -qx "describe --format Json --apphost $SNAP/Sample.Stack.AppHost --non-interactive --nologo" $LOG/aspire.log'
t "ls <id> rows: state, health, URLs, switch targets (object properties)" \
  '[[ $RC == 0 ]] && has "^web +Running +Healthy +http://localhost:23000/new  api=local log-level=quiet$"'
t "ls <id> rows: list-form properties" 'has "^api +Running +Healthy +http://localhost:23002/swagger https://localhost:23001/swagger  quotes=local$"'
t "ls <id> rows: resource without URLs, sorted, never prints env" 'has "^quotes +NotStarted$" && [[ ${${(f)OUT}[2]} == api* ]] && ! has "do-not-print"'
dh ls 102
t "ls <id> of a stopped stack fails" '[[ $RC == 1 ]] && herr "102 is not running"'
dh ls 999
t "ls <unknown id> fails" '[[ $RC == 1 ]] && herr "no workspace .999."'

C=$WS dh url api https
t "url <res> <endpoint> inside the workspace" '[[ $RC == 0 && $OUT == "https://localhost:23001/swagger" ]]'
dh url api --ws 101-demo
t "url <res> --ws: first URL" '[[ $RC == 0 && $OUT == "http://localhost:23002/swagger" ]]'
X=(STACKFORK_WS=101-demo) dh url web-abcd
t "url matches the full resource name too" '[[ $RC == 0 && $OUT == "http://localhost:23000/new" ]]'
C=$WS dh url api grpc
t "url with an unknown endpoint lists the known ones" '[[ $RC == 1 ]] && herr "has no endpoint .grpc. \(it has http, https\)"'
C=$WS dh url quotes
t "url of a resource without URLs fails" '[[ $RC == 1 ]] && herr "quotes has no URL"'
C=$WS dh url nope
t "url of an unknown resource fails" '[[ $RC == 1 ]] && herr "no resource .nope. in 101-demo"'
: > $LOG/aspire.log
dh url web
t "url outside a workspace uses main" '[[ $RC == 0 ]] && grep -qx "describe --format Json --apphost $S/Sample.Stack.AppHost --non-interactive --nologo" $LOG/aspire.log'
print -r -- $FIX/describe.json > $CTL/describe.path
dh ls main
t "ls main parses an 'aspire describe' of a Parameter, two Projects and an Executable" \
  '[[ $RC == 0 && ${#${(f)OUT}} == 5 ]] && [[ ${${(f)OUT}[2]} == api* ]] && has "^api +Running +Healthy +http://localhost:5101 https://localhost:7101/swagger  quotes=dev log-level=quiet$" && has "^quotes-dev-apikey +Running +Healthy$" && has "^redis-local +Running +tcp://localhost:6379$" && has "^web +Running +Unhealthy +http://localhost:4000/new  api=local$"'
dh url api https --ws main
t "url against the describe fixture" '[[ $RC == 0 && $OUT == "https://localhost:7101/swagger" ]]'
rm $CTL/describe.path

print "== ls --follow"
zmodload zsh/datetime; zmodload -F zsh/stat b:zstat
LIVE=$H/.stackfork/live.json
S0=$EPOCHREALTIME; dh ls --json; S1=$EPOCHREALTIME
t "ls takes aspire ps's array as soon as it is whole, not when aspire exits 2 s later" '[[ $RC == 0 ]] && (( S1 - S0 < 1.5 ))'
ROWS=$(data)
S0=$EPOCHREALTIME; dh ls 101-demo --json; S1=$EPOCHREALTIME
RES=$(jq -c .resources <<< $(data))
t "ls <id> takes aspire describe's JSON as soon as it is whole, not when aspire exits 2 s later" '[[ $RC == 0 && $(jq length <<< $RES) == 4 ]] && (( S1 - S0 < 1.5 ))'
touch $CTL/describe.fail
dh ls 101-demo
rm $CTL/describe.fail
t "ls <id> when aspire describe fails: exit 1 with its error" '[[ $RC == 1 ]] && herr "aspire describe failed for 101-demo: stub: describe failed"'
: > $CTL/follow.pids
( cd $T && exec env -i HOME=$H PATH=$TPATH USER=$USER TMPDIR=$TMPDIR LANG=en_US.UTF-8 STACKFORK_TEST_LOG=$LOG STACKFORK_TEST_CTL=$CTL \
    $BIN ls --follow --json ) >$LOG/follow.out 2>$LOG/follow.err &
FPID=$!
for i in {1..100}; do jq -e '.resources["101-demo"] | length == 4' $LIVE >/dev/null 2>&1 && [[ -s $LOG/follow.out ]] && break; sleep 0.1; done
t "ls --follow --json: the first line names live.json and the watcher's pid" \
  '[[ $(head -n 1 $LOG/follow.out) == "{\"schema\":1,\"type\":\"live\",\"path\":\"$LIVE\",\"pid\":$FPID}" && -f $H/.stackfork/live.lock ]]'
t "live.json: ls --json's rows, a beat, and each running stack's resources as ls <id> --json has them" \
  'jq -e --argjson rows "$ROWS" --argjson res "$RES" ".schema == 1 and .pid == $FPID and (.beatAt | type) == \"number\" and .changedAt <= .beatAt and .rows == \$rows and .resources == {\"101-demo\": \$res, main: \$res} and .mainStack == \"sample\"" $LIVE >/dev/null'
t "ls --follow runs aspire ps --follow and describe --follow on each running AppHost" \
  'grep -qx "ps --format Json --follow --non-interactive --nologo" $LOG/aspire.log && grep -qx "describe --follow --format Json --apphost $SNAP/Sample.Stack.AppHost --non-interactive --nologo" $LOG/aspire.log && grep -qx "describe --follow --format Json --apphost $S/Sample.Stack.AppHost --non-interactive --nologo" $LOG/aspire.log'
dh ls --follow --json
t "a second ls --follow exits at once, naming the running watcher" \
  '[[ $RC == 0 && $OUT != *$'"'\\n'"'* ]] && jq -e --arg live $LIVE ".type == \"result\" and .command == \"ls\" and .data == {follow: \"running\", pid: $FPID, live: \$live}" <<< $OUT >/dev/null'
dh ls --json; CJ=$(data); dh ls --fresh --json
t "ls --json from live.json equals the computed rows" '[[ $RC == 0 && $CJ == $(data) && $CJ == $ROWS ]]'
dh ls; CT=$OUT; dh ls --fresh
t "ls prints the same from live.json as computed" '[[ $RC == 0 && -n $OUT && $CT == $OUT ]]'
for f in --running "--stack sample"; do
  dh ls ${=f} --json; CJ=$(data); dh ls ${=f} --fresh --json
  t "ls $f --json from live.json equals the computed rows" '[[ $RC == 0 && $CJ == $(data) ]]'
done
: > $LOG/aspire.log
dh ls 101-demo --json; CJ=$(data); dh ls 101-demo; CT=$OUT
t "ls <id> answers from live.json: no aspire describe" '! grep -q "^describe --format" $LOG/aspire.log'
dh ls 101-demo --fresh --json
t "ls <id> --json from live.json equals the computed one" '[[ $RC == 0 && $CJ == $(data) ]] && grep -q "^describe --format" $LOG/aspire.log'
dh ls 101-demo --fresh
t "ls <id> prints the same from live.json as computed" '[[ $RC == 0 && $CT == $OUT ]]'
dh ls main --json; CJ=$(data); dh ls main --fresh --json
t "ls main --json from live.json equals the computed one" '[[ $RC == 0 && $CJ == $(data) ]]'
dh ls --follow --fresh
t "ls --follow takes no --fresh" '[[ $RC == 2 ]]'
cp $H/.stackfork/registry.json $TMP/registry.json
jq '.workspaces["104"] = {stack: "sample", root: "/nowhere/104", portStart: 23400}' $TMP/registry.json > $TMP/registry.new && mv $TMP/registry.new $H/.stackfork/registry.json
for i in {1..50}; do jq -e '.rows | any(.id == "104")' $LIVE >/dev/null && break; sleep 0.1; done
t "a registry change shows up in live.json within moments" 'jq -e ".rows | any(.id == \"104\" and .state == \"stopped\")" $LIVE >/dev/null'
cp $TMP/registry.json $H/.stackfork/registry.json
for i in {1..50}; do jq -e '.rows | all(.id != "104")' $LIVE >/dev/null && break; sleep 0.1; done
cp $H/.stackfork/config.json $TMP/config.json
jq '.ports.windowSize = 50' $TMP/config.json > $TMP/config.new && mv $TMP/config.new $H/.stackfork/config.json
for i in {1..50}; do jq -e '.rows | any(.id == "101-demo" and .portEnd == 23049)' $LIVE >/dev/null && break; sleep 0.1; done
t "a config.json change shows up in live.json within moments: config.json is read anew" 'jq -e ".rows | any(.id == \"101-demo\" and .portEnd == 23049)" $LIVE >/dev/null'
cp $TMP/config.json $H/.stackfork/config.json
for i in {1..50}; do jq -e '.rows | any(.id == "101-demo" and .portEnd == 23099)' $LIVE >/dev/null && break; sleep 0.1; done
DESCRIBER=$(for p in ${(f)"$(<$CTL/follow.pids)"}; do ps -p $p -o pid=,command= 2>/dev/null; done | grep "describe --follow.*$SNAP/" | awk '{print $1}' | head -n 1)
touch $CTL/follow.delay
kill $DESCRIBER
for i in {1..30}; do jq -e '.resources["101-demo"] == []' $LIVE >/dev/null && break; sleep 0.05; done
t "a describe --follow that ends drops its stack's resources from live.json until it is back" '[[ -n $DESCRIBER ]] && jq -e ".resources[\"101-demo\"] == []" $LIVE >/dev/null'
rm $CTL/follow.delay
for i in {1..60}; do jq -e '.resources["101-demo"] | length == 4' $LIVE >/dev/null && break; sleep 0.1; done
t "... and they are back once it restarts" 'jq -e ".resources[\"101-demo\"] | length == 4" $LIVE >/dev/null'
touch $CTL/ps.slow $H/.stackfork/registry.json
S0=$EPOCHREALTIME
for i in {1..120}; do (( $(jq .beatAt $LIVE) > S0 * 1000 + 500 )) && break; sleep 0.1; done
t "a recompute stuck on a slow aspire ps still beats live.json and live.lock" \
  '(( $(jq .beatAt $LIVE) > S0 * 1000 + 500 && $(zstat +mtime $H/.stackfork/live.lock) >= ${S0%.*} ))'
rm $CTL/ps.slow
FOLLOWERS=(${(f)"$(<$CTL/follow.pids)"})
kill $FPID; wait $FPID 2>/dev/null
for i in {1..30}; do ps -p ${(j:,:)FOLLOWERS} >/dev/null || break; sleep 0.1; done
t "killing the watcher removes live.lock and stops its aspire followers" \
  '[[ ! -e $H/.stackfork/live.lock && ! -e $H/.stackfork/live.pids && ${#FOLLOWERS} -ge 3 ]] && ! ps -p ${(j:,:)FOLLOWERS} >/dev/null'
follow_bg() { ( cd $T && exec env -i HOME=$H PATH=$TPATH USER=$USER TMPDIR=$TMPDIR LANG=en_US.UTF-8 STACKFORK_TEST_LOG=$LOG STACKFORK_TEST_CTL=$CTL \
    $BIN ls --follow --json ) >$LOG/$1.out 2>$LOG/$1.err & }
: > $CTL/follow.pids
follow_bg follow2; FPID=$!
# A follower writes its own pid a moment before the watcher saves it: kill only once all are in live.pids.
for i in {1..100}; do [[ $(wc -l < $CTL/follow.pids) -ge 3 && $(sort $CTL/follow.pids) == $(sort $H/.stackfork/live.pids 2>/dev/null) ]] && break; sleep 0.1; done
FOLLOWERS=(${(f)"$(<$CTL/follow.pids)"})
kill -9 $FPID; wait $FPID 2>/dev/null
touch $CTL/ps.fail
follow_bg follow3; FPID=$!
for i in {1..50}; do jq -e ".pid == $FPID and .error != null" $LIVE >/dev/null 2>&1 && ! ps -p ${(j:,:)FOLLOWERS} >/dev/null && break; sleep 0.1; done
t "a watcher taking over a hard-killed one's lock stops the aspire followers it left" \
  '[[ ${#FOLLOWERS} -ge 3 ]] && ! ps -p ${(j:,:)FOLLOWERS} >/dev/null'
t "ls --follow --json: the live line comes first even when aspire ps fails" \
  '[[ $(head -n 1 $LOG/follow3.out) == "{\"schema\":1,\"type\":\"live\",\"path\":\"$LIVE\",\"pid\":$FPID}" ]]'
t "a watcher whose aspire ps fails writes an error to live.json, no rows" 'jq -e ".pid == $FPID and (.error | contains(\"aspire ps\")) and .rows == null" $LIVE >/dev/null'
dh ls --json
t "... so ls computes and warns that aspire ps failed" '[[ $RC == 0 ]] && grep -q "\"code\":\"aspire-failed\"" <<< $OUT'
kill $FPID; wait $FPID 2>/dev/null
rm $CTL/ps.fail

print "== ls from live.json"
sleep 600 & SPID=$!
sleep 0 & DEAD=$!; wait $DEAD
ms() { print ${$(( EPOCHREALTIME * 1000 + ${1:-0} ))%.*} }
# live.json as a watcher with pid $2 (default: a live one) wrote it $1 ms ago (default 0): main's dashboard and 101-demo's first resource marked.
fake_live() {
  local pid=${2:-$SPID}
  jq -n --argjson pid $pid --argjson beat $(ms -${1:-0}) --argjson rows $ROWS --argjson res $RES \
    '{schema: 1, pid: $pid, beatAt: $beat, changedAt: $beat, rows: ($rows | .[0].dashboardUrl = "http://cached/"), resources: {"101-demo": ($res | .[0].state = "Cached")}}' > $LIVE
  print -n $pid > $H/.stackfork/live.lock
}
fake_live
dh ls --json
t "ls answers from live.json while its watcher lives" '[[ $RC == 0 && $(jq -r ".[0].dashboardUrl" <<< $(data)) == http://cached/ ]]'
dh ls
t "ls prints live.json's rows" '[[ $RC == 0 ]] && has "^  dashboard  http://cached/$"'
dh ls --running --json
t "ls --running filters live.json's rows" '[[ $RC == 0 && $(jq -r ".[0].dashboardUrl" <<< $(data)) == http://cached/ ]] && jq -e "all(.state != \"stopped\")" <<< $(data) >/dev/null'
dh ls --stack sample --json
t "ls --stack filters live.json's rows" '[[ $RC == 0 && $(jq -r ".[0].dashboardUrl" <<< $(data)) == http://cached/ ]] && jq -e "all(.stack == \"sample\")" <<< $(data) >/dev/null'
dh ls --fresh --json
t "ls --fresh computes" '[[ $RC == 0 && $(jq -r ".[0].dashboardUrl" <<< $(data)) != http://cached/ ]]'
dh ls 101-demo --json
t "ls <id> answers from live.json's resources" '[[ $RC == 0 && $(jq -r ".resources[0].state" <<< $(data)) == Cached && $(jq -r .id <<< $(data)) == 101-demo ]]'
dh ls 101-demo
t "ls <id> prints live.json's resources" '[[ $RC == 0 ]] && has " Cached "'
dh ls 101-demo --fresh --json
t "ls <id> --fresh computes" '[[ $RC == 0 && $(jq -r ".resources[0].state" <<< $(data)) != Cached ]]'
dh ls main --json
t "ls <id> without its resources in live.json computes" '[[ $RC == 0 && $(jq -r ".resources | length" <<< $(data)) == 4 && $(jq -r .dashboardUrl <<< $(data)) != http://cached/ ]]'
fake_live 31000
dh ls --json
t "ls with a live.json older than 30 s computes" '[[ $RC == 0 && $(jq -r ".[0].dashboardUrl" <<< $(data)) != http://cached/ ]]'
fake_live; rm $H/.stackfork/live.lock
dh ls 101-demo --json
t "ls without live.lock computes" '[[ $RC == 0 && $(jq -r ".resources[0].state" <<< $(data)) != Cached ]]'
fake_live 0 $DEAD
dh ls --json
t "ls whose watcher's pid is gone computes" '[[ $RC == 0 && $(jq -r ".[0].dashboardUrl" <<< $(data)) != http://cached/ ]]'
fake_live; jq '.error = "x"' $LIVE > $TMP/live.new && mv $TMP/live.new $LIVE
dh ls --json
t "ls with an error in live.json computes" '[[ $RC == 0 && $(jq -r ".[0].dashboardUrl" <<< $(data)) != http://cached/ ]]'
fake_live; jq --argjson res $RES '.resources.main = ($res | .[0].state = "Cached") | .mainStack = "other"' $LIVE > $TMP/live.new && mv $TMP/live.new $LIVE
dh ls main --json
t "ls main computes when live.json's main resources are another stack's" '[[ $RC == 0 && $(jq -r ".resources[0].state" <<< $(data)) != Cached ]]'
jq '.mainStack = "sample"' $LIVE > $TMP/live.new && mv $TMP/live.new $LIVE
dh ls main --json
t "ls main answers from live.json when its main resources are this stack's" '[[ $RC == 0 && $(jq -r ".resources[0].state" <<< $(data)) == Cached ]]'
rm -f $LIVE $H/.stackfork/live.lock

print "== doctor --follow"
DJ=$H/.stackfork/doctor.json
( cd $T && exec env -i HOME=$H PATH=$TPATH USER=$USER TMPDIR=$TMPDIR LANG=en_US.UTF-8 STACKFORK_TEST_LOG=$LOG STACKFORK_TEST_CTL=$CTL \
    $BIN doctor --follow --json ) >$LOG/dfollow.out 2>$LOG/dfollow.err &
DPID=$!
for i in {1..900}; do jq -e '.at != null and .machineAt != null and .stackAt != null' $DJ >/dev/null 2>&1 && break; sleep 0.1; done
t "doctor --follow --json: the first line names doctor.json and the watcher's pid, which doctor.lock holds" \
  '[[ $(head -n 1 $LOG/dfollow.out) == "{\"schema\":1,\"type\":\"doctor\",\"path\":\"$DJ\",\"pid\":$DPID}" && $(<$H/.stackfork/doctor.lock) == $DPID ]]'
t "doctor.json: the rows of all three parts, each marked, a beat and the probe times" \
  'jq -e ".schema == 1 and .pid == $DPID and .changedAt <= .beatAt and .at <= .beatAt and .machineAt <= .beatAt and (.checks | any(.name == \"git\" and .part == \"machine\")) and (.checks | any(.name == \"hooks\" and .part == \"stack\")) and (.checks | any(.name == \"redis-local\" and .status == \"ok\" and .part == \"net\"))" $DJ >/dev/null'
dh doctor --follow --json
t "a second doctor --follow exits at once, naming the running watcher" \
  '[[ $RC == 0 ]] && jq -e --arg f $DJ ".type == \"result\" and .command == \"doctor\" and .data == {follow: \"running\", pid: $DPID, doctor: \$f}" <<< $OUT >/dev/null'
dh doctor; DT=$OUT DRC=$RC
dh doctor --json; DJS=$(data)
dh doctor --cached
t "doctor --cached prints what doctor prints, with its exit" '[[ -n $DT && $OUT == $DT && $RC == $DRC ]]'
dh doctor --cached --json
t "doctor --cached --json: doctor's checks, cached, and when its oldest part was checked" \
  'jq -e --argjson d "$DJS" --argjson at $(jq "[.at, .machineAt, .stackAt] | min" $DJ) ".checks == \$d.checks and .cached == true and .at == \$at" <<< $(data) >/dev/null'
for f in "--stack sample" "--only machine" "--only stack" "--only net" "--only machine,net"; do
  dh doctor ${=f}; DT=$OUT; dh doctor ${=f} --json; DJS=$(data)
  dh doctor ${=f} --cached; CT=$OUT; dh doctor ${=f} --cached --json
  t "doctor $f --cached gives what doctor $f gives" '[[ $CT == $DT ]] && jq -e --argjson d "$DJS" ".checks == \$d.checks and .cached == true" <<< $(data) >/dev/null'
done
L0=$(jq .stackAt $DJ) N0=$(jq .at $DJ)
cp $SJ $TMP/sj.jsonc && cp $TMP/sj.jsonc $SJ
for i in {1..900}; do (( $(jq .stackAt $DJ) > L0 && $(jq .at $DJ) > N0 )) && break; sleep 0.1; done
t "a stack file change probes the stack and net parts again at once" '(( $(jq .stackAt $DJ) > L0 && $(jq .at $DJ) > N0 ))'
M0=$(jq .machineAt $DJ)
sed 's/"tools": \[/"tools": ["git", /' $TMP/sj.jsonc > $SJ
dh doctor --cached --only machine --stack sample --json
cp $TMP/sj.jsonc $SJ
t "doctor --cached: a tool's neededBy follows a stack.jsonc tools edit without a machine probe; path and version stay" \
  '[[ $(jq .machineAt $DJ) == $M0 ]] && jq -e --arg s $STUBS ".cached == true and (.checks[] | select(.name == \"git\") | .neededBy == [{kind: \"stack\", stack: \"sample\"}, {kind: \"tools\", stack: \"sample\"}] and .path == (\$s + \"/git\") and (.version | type) == \"string\")" <<< $(data) >/dev/null'
kill $DPID; wait $DPID 2>/dev/null
t "killing the doctor watcher removes doctor.lock; doctor.json is left to age out" '[[ ! -e $H/.stackfork/doctor.lock && -f $DJ ]]'
dh doctor --cached --json
t "doctor --cached without a watcher runs doctor" '[[ $(data) != null ]] && jq -e ".cached == null and (.checks | any(.name == \"git\"))" <<< $(data) >/dev/null'
dh doctor --cached-only --json
t "doctor --cached-only without a watcher runs nothing: no checks, cached false" '[[ $RC == 0 && $(jq -c . <<< $(data)) == "{\"checks\":[],\"cached\":false}" ]]'
# doctor.json as a live watcher wrote it $1 ms ago: a machine row for git, a failing net row for the stack.
fake_doctor() {
  jq -n --argjson pid $SPID --argjson beat $(ms -${1:-0}) '{schema: 1, pid: $pid, beatAt: $beat, changedAt: $beat, at: ($beat - 5000), machineAt: ($beat - 9000), stackAt: ($beat - 7000),
    checks: [{name: "git", status: "ok", detail: "git cached", stack: null, part: "machine", line: "ok    git cached"}, {name: "dev-x", status: "fail", detail: "x  unreachable", stack: "sample", part: "net", line: "FAIL  dev-x cached"}]}' > $DJ
  print -n $SPID > $H/.stackfork/doctor.lock
}
fake_doctor
dh doctor --cached --json
t "doctor --cached answers from doctor.json: its rows, cached, at (its oldest part, machine here), exit 1 on a FAIL" \
  '[[ $RC == 1 ]] && jq -e --argjson c "$(jq -c .checks $DJ)" --argjson at $(jq .machineAt $DJ) ".checks == \$c and .cached == true and .at == \$at" <<< $(data) >/dev/null'
dh doctor --cached
t "doctor --cached prints doctor.json's lines" '[[ $RC == 1 && $OUT == $'"'"'ok    git cached\nFAIL  dev-x cached'"'"' ]]'
dh doctor --cached --only machine --json
t "doctor --cached --only machine: the machine rows and when they ran" '[[ $RC == 0 && $(jq -c "[.checks[].name]" <<< $(data)) == "[\"git\"]" && $(jq .at <<< $(data)) == $(jq .machineAt $DJ) ]]'
dh doctor --cached --only net --stack sample --json
t "doctor --cached --only net --stack: that stack's net rows" '[[ $RC == 1 && $(jq -c "[.checks[].name]" <<< $(data)) == "[\"dev-x\"]" && $(jq .at <<< $(data)) == $(jq .at $DJ) ]]'
dh doctor --cached-only --json
t "doctor --cached-only answers from doctor.json like --cached" '[[ $RC == 1 ]] && jq -e ".cached == true and (.checks | length) == 2" <<< $(data) >/dev/null'
fake_doctor 31000
dh doctor --cached --json
t "doctor --cached with a doctor.json older than 30 s runs doctor" 'jq -e ".cached == null and (.checks | any(.detail == \"git cached\") | not)" <<< $(data) >/dev/null'
fake_doctor; jq 'del(.machineAt)' $DJ > $TMP/dj && mv $TMP/dj $DJ
dh doctor --cached --json
t "doctor --cached with a doctor.json of an older watcher runs doctor" 'jq -e ".cached == null" <<< $(data) >/dev/null'
fake_doctor
dh doctor --json
t "plain doctor never reads doctor.json" 'jq -e ".cached == null and (.checks | any(.detail == \"git cached\") | not)" <<< $(data) >/dev/null'
rm -f $DJ $H/.stackfork/doctor.lock
kill $SPID

print "== apps"
: > $LOG/aspire.log
dh url 101-demo --json
t "url <id> without services.jsonc: no apps, exit 1 (not-found)" '[[ $RC == 1 ]] && ev ".type == \"error\" and .code == \"not-found\" and (.message | test(\"101-demo has no apps\"))"'
cp $FIX/services.jsonc $S/services.jsonc
dh ls --json
t "ls --json: main's apps on the catalog's ports, https where the service has it, in catalog order" \
  '[[ $RC == 0 && $(jq -c ".[0].apps" <<< $(data)) == "[{\"service\":\"web\",\"url\":\"http://localhost:5100/new\"},{\"service\":\"admin\",\"url\":\"https://localhost:5443/admin\"}]" ]]'
t "ls --json: a workspace's apps at portStart + workspacePorts, a stopped one too, none for an orphan" \
  '[[ $(jq -c "[.[1].apps[].url, .[2].apps[].url, (.[3].apps | length)]" <<< $(data)) == "[\"http://localhost:23000/new\",\"https://localhost:23001/admin\",\"http://localhost:23100/new\",\"https://localhost:23101/admin\",0]" ]]'
dh ls
t "ls: an app row per app" \
  '[[ $RC == 0 ]] && has "^  app +http://localhost:5100/new \(web\)$" && has "^  app +https://localhost:5443/admin \(admin\)$" && has "^  app +http://localhost:23100/new \(web\)$" && [[ $(grep -c "^  app " <<< $OUT) == 6 ]]'
: > $LOG/aspire.log
dh url 102
t "url <id>: every app, a line each, for a stopped stack, without asking aspire" \
  '[[ $RC == 0 && $OUT == "web    http://localhost:23100/new"$'"'"'\n'"'"'"admin  https://localhost:23101/admin" ]] && ! grep -q describe $LOG/aspire.log'
dh url 102 admin
t "url <id> <service>: that link alone" '[[ $RC == 0 && $OUT == "https://localhost:23101/admin" ]]'
dh url main web --json
t "url main <service> --json: {service, url}" '[[ $RC == 0 && $(data) == "{\"service\":\"web\",\"url\":\"http://localhost:5100/new\"}" ]]'
dh url 102 --json
t "url <id> --json: an array of {service, url}" '[[ $RC == 0 && $(jq -c "map(.service)" <<< $(data)) == "[\"web\",\"admin\"]" ]]'
dh url 101-demo nope
t "url <id> <unknown service>: usage error listing the apps" '[[ $RC == 2 ]] && herr "no app .nope. in 101-demo \(apps: web, admin\)"'
C=$WS/repos/api dh url
t "url with no arguments: the apps of the workspace the cwd is in" '[[ $RC == 0 && ${${(f)OUT}[1]} == "web    http://localhost:23000/new" ]]'
: > $LOG/aspire.log
dh url web --ws 101-demo
t "url <resource> still asks aspire describe" '[[ $RC == 0 && $OUT == "http://localhost:23000/new" ]] && grep -q describe $LOG/aspire.log'
PORTS=$H/.stackfork/ports
mkdir -p $PORTS
print -r -- "{\"stack\":\"sample\",\"workspace\":\"102\",\"resource\":\"web\",\"endpoint\":\"https\",\"pid\":$$}" > $PORTS/5200.json
dh url 102 web
t "url <id> <service>: the URL on the pool port the service holds" '[[ $RC == 0 && $OUT == "https://localhost:5200/new" ]]'
grep -v '^//' $FIX/services.jsonc | jq '.services.web.ports.https = [5200, 5201]' > $S/services.jsonc
dh url main web
t "a pool endpoint in ports leaves the app on its fixed port" '[[ $RC == 0 && $OUT == "http://localhost:5100/new" ]]'
dh doctor --only stack --json
t "doctor: a row per pool endpoint names the holder of each port" \
  'jq -e ".checks | any(.name == \"port-pool\" and .status == \"ok\" and .detail == \"port pool web.https: 5200 sample · 102 web, 5201 free\")" <<< $(data) >/dev/null'
cp $FIX/services.jsonc $S/services.jsonc
print -r -- "{\"stack\":\"sample\",\"workspace\":\"102\",\"resource\":\"web\",\"endpoint\":\"https\",\"pid\":99999}" > $PORTS/5200.json
dh url 102 web
t "url <id> <service>: a holder whose AppHost is gone holds nothing" '[[ $RC == 0 && $OUT == "http://localhost:23100/new" ]]'
rm -rf $PORTS
dh up 102
t "up prints a line per app" '[[ $RC == 0 ]] && has "^app        http://localhost:23100/new \(web\)$" && has "^app        https://localhost:23101/admin \(admin\)$"'
dh down 102
grep -v '^//' $FIX/services.jsonc | jq 'del(.services.admin)' > $S/services.jsonc
dh url main
t "one app: url <id> prints its line" '[[ $RC == 0 && $OUT == "web  http://localhost:5100/new" ]]'
rm $S/services.jsonc

print "== path, aspire, open"
dh path api
t "path outside a workspace: main checkout" '[[ $RC == 0 && $OUT == $R/api ]]'
dh path api --ws 101-demo
t "path --ws <id>" '[[ $RC == 0 && $OUT == $WS/repos/api ]]'
X=(STACKFORK_WS=101-demo) dh path QUOTES
t "path with STACKFORK_WS, repo by folder in any case" '[[ $RC == 0 && $OUT == $WS/repos/quotes ]]'
C=$WS/repos/api/src dh path web
t "path from a cwd inside the workspace" '[[ $RC == 0 && $OUT == $WS/repos/web ]]'
C=$WS dh path api --ws main
t "path --ws main from inside a workspace" '[[ $RC == 0 && $OUT == $R/api ]]'
X=(STACKFORK_WS=main) C=$WS dh path api
t "path with STACKFORK_WS=main" '[[ $RC == 0 && $OUT == $R/api ]]'
X=(STACKFORK_WS=102) C=$WS dh path api
t "STACKFORK_WS beats the cwd" '[[ $RC == 0 && $OUT == $WS1/repos/api ]]'
mkdir -p $R/.workspaces/junk/sub
C=$R/.workspaces/junk/sub dh path api
t "cwd inside .workspaces that is no workspace: error, not main" '[[ $RC == 1 ]] && herr "is inside .* but in no workspace"'
C=$R/.workspaces dh path api
t "cwd = .workspaces itself: error" '[[ $RC == 1 ]] && herr "but in no workspace"'
mkdir -p $R/.workspaces/777-x
C=$R/.workspaces/777-x dh path api
t "cwd in a folder with a valid id but no workspace.json: error" '[[ $RC == 1 ]] && herr "but in no workspace"'
rm -rf $R/.workspaces/junk $R/.workspaces/777-x
X=(STACKFORK_WS=12345) dh path api
t "STACKFORK_WS naming no workspace: error" '[[ $RC == 1 ]] && herr "no workspace .12345."'
dh path Nope
t "path of an unknown repo fails" '[[ $RC == 1 ]] && herr "unknown repo .Nope."'

: > $LOG/aspire.log
C=$WS/repos/api dh aspire describe --format Json
t "aspire from inside a workspace targets the snapshot" '[[ $(lastlog aspire) == "describe --format Json --apphost $SNAP/Sample.Stack.AppHost --non-interactive --nologo" ]]'
dh aspire resource web restart
t "aspire outside a workspace targets main" '[[ $(lastlog aspire) == "resource web restart --apphost $S/Sample.Stack.AppHost --non-interactive --nologo" ]]'
X=(STACKFORK_WS=101-demo) dh aspire logs quotes -- --tail 5
t "aspire puts its options before a '--'" '[[ $(lastlog aspire) == "logs quotes --apphost $SNAP/Sample.Stack.AppHost --non-interactive --nologo -- --tail 5" ]]'
dh aspire --help
t "aspire --help passes through" '[[ $(lastlog aspire) == "--help --apphost $S/Sample.Stack.AppHost --non-interactive --nologo" ]]'
dh aspire --ws 101-demo resource web restart
t "aspire --ws <id> picks that workspace from outside it" '[[ $(lastlog aspire) == "resource web restart --apphost $SNAP/Sample.Stack.AppHost --non-interactive --nologo" ]]'
C=$WS dh aspire --ws main resource web restart
t "aspire --ws main picks main from inside a workspace" '[[ $(lastlog aspire) == "resource web restart --apphost $S/Sample.Stack.AppHost --non-interactive --nologo" ]]'
dh aspire --ws 101-demo
t "aspire --ws <id> with nothing else: usage error" '[[ $RC == 2 ]] && herr "usage: stackfork aspire \[--ws <id>\]"'
dh aspire exit-7
t "aspire passes the exit code through" '[[ $RC == 7 ]]'
S0=$EPOCHREALTIME; dh aspire describe --format json; S1=$EPOCHREALTIME
t "aspire describe --format json prints the JSON and ends once it is whole" \
  '[[ $RC == 0 && $(sed 1d <<< $OUT | jq -c . 2>/dev/null | head -n 1) == $(jq -c . $CTL/describe.json) ]] && has "^Finding AppHosts" && (( S1 - S0 < 1.5 ))'
S0=$EPOCHREALTIME; dh aspire ps --format=JSON; S1=$EPOCHREALTIME
t "aspire ps --format=JSON, without --apphost, ends once its array is whole" \
  '[[ $RC == 0 && $(jq -c . <<< $OUT) == $(jq -c . $CTL/ps.json) && $(lastlog aspire) == "ps --format=JSON --non-interactive --nologo" ]] && (( S1 - S0 < 1.5 ))'
dh aspire doctor --format Json
t "aspire doctor, a command about the machine, gets no --apphost" '[[ $(lastlog aspire) == "doctor --format Json --non-interactive --nologo" ]]'
S0=$EPOCHREALTIME; dh aspire describe --format Json -f; S1=$EPOCHREALTIME
t "aspire describe -f is a plain passthrough" '[[ $RC == 0 ]] && (( S1 - S0 >= 2 ))'
touch $CTL/describe.fail
dh aspire describe --format Json
rm $CTL/describe.fail
t "aspire describe --format Json that prints no JSON: its exit code and stderr" '[[ $RC == 9 && -z $OUT ]] && herr "^stub: describe failed$"'
S0=$EPOCHREALTIME; dh aspire resource web start; S1=$EPOCHREALTIME
t "aspire resource <name> start waits for the exit code" '[[ $RC == 6 ]] && (( S1 - S0 >= 1 ))'
C=$R/.workspaces dh aspire ps
t "aspire from inside .workspaces with no workspace: error" '[[ $RC == 1 ]] && herr "in no workspace"'

print "== open, sessions"
CF=$H/.stackfork/config.json
cp $CF $TMP/config.json
ENC=$(/usr/bin/python3 -c 'import sys,urllib.parse; print(urllib.parse.quote(sys.argv[1], safe=""))' $WS)
DESK="$H/Library/Application Support/Claude/claude-code-sessions/acct/org"
mkdir -p $DESK
# desk <file> <json fields>: times are ms from 2026-01-01T00:00:00Z
desk() { jq -n --arg ws $WS --arg r $R "{title: \"t\", isArchived: false, createdAt: 1767225600000} + ($2)" > "$DESK/$1" }
at() { print $(( 1767225600000 + $1 * 1000 )) }
desk local_aaaa.json "{sessionId: \"local_aaaa\", cwd: \$ws, title: \"Root work\", lastActivityAt: $(at 20), cliSessionId: \"c-linked\", priorCliSessionIds: [\"c-prior\"]}"
desk local_bbbb.json "{sessionId: \"local_bbbb\", cwd: (\$ws + \"/repos/api\"), originCwd: (\$ws + \"/repos/api\"), title: \"Repo work\", lastActivityAt: $(at 30)}"
desk local_cccc.json "{sessionId: \"local_cccc\", cwd: \"/elsewhere\", originCwd: (\$ws + \"/.claude/worktrees/x\"), title: \"In a worktree\", lastActivityAt: $(at 5)}"
desk local_dddd.json "{sessionId: \"local_dddd\", cwd: \$ws, title: \"Old\", isArchived: true, lastActivityAt: $(at 40)}"
desk local_ffff.json "{sessionId: \"local_ffff\", cwd: (\$r + \"/.workspaces/102\"), lastActivityAt: $(at 50)}"
desk local_gggg.json "{sessionId: \"local_gggg\", cwd: (\$r + \"/api\"), title: \"Main work\", lastActivityAt: $(at 1)}"
print -r -- '{not json' > "$DESK/local_eeee.json"
proj() { print -r -- $H/.claude/projects/${1//[^a-zA-Z0-9]/-} }
mkdir -p $(proj $WS) $(proj $WS/repos/web) $(proj $WS-old)
jq -nc --arg ws $WS '{type: "user", cwd: $ws, timestamp: "2026-01-01T00:00:08.000Z", message: {role: "user", content: "linked"}}' > $(proj $WS)/c-linked.jsonl
jq -nc --arg ws $WS '{type: "user", cwd: $ws, timestamp: "2026-01-01T00:00:06.000Z", message: {role: "user", content: "before /clear"}}' > $(proj $WS)/c-prior.jsonl
{ jq -nc --arg ws $WS '{type: "user", cwd: $ws, timestamp: "2026-01-01T00:00:02.000Z", message: {role: "user", content: "<command-name>/clear</command-name>"}}'
  jq -nc --arg ws $WS '{type: "user", cwd: $ws, timestamp: "2026-01-01T00:00:03.000Z", message: {role: "user", content: "fix the flaky\ntest please"}}'
  jq -nc --arg ws $WS '{type: "assistant", cwd: $ws, timestamp: "2026-01-01T00:00:10.000Z", message: {role: "assistant", content: []}}'
  print -r -- '{"type":"summary","summary":"Flaky test fix","leafUuid":"x"}' } > $(proj $WS)/c-solo.jsonl
jq -nc --arg ws $WS/repos/web --arg t "$(printf 'w%.0s' {1..100})" '{type: "user", cwd: $ws, timestamp: "2026-01-01T00:00:15.000Z", message: {role: "user", content: [{type: "text", text: $t}]}}' > $(proj $WS/repos/web)/c-web.jsonl
print -r -- 'garbage' > $(proj $WS)/c-broken.jsonl
jq -nc --arg ws $WS-old '{type: "user", cwd: $ws, timestamp: "2026-01-01T00:00:59.000Z", message: {role: "user", content: "other"}}' > $(proj $WS-old)/c-other.jsonl

X=(TZ=UTC) dh sessions 101-demo --json
if mac; then
  t "sessions: Desktop and CLI sessions in the workspace and under it, newest first; archived, other folders and the CLI transcripts a Desktop session runs or ran on left out" \
    '[[ $RC == 0 && $(jq -c "[.sessions[].id]" <<< $(data)) == "[\"local_bbbb\",\"local_aaaa\",\"c-web\",\"c-solo\",\"local_cccc\"]" ]]'
  t "sessions --json: id, source, title, times, archived, cwd, waiting" \
    'jq -e --arg ws $WS ".sessions[1] == {id: \"local_aaaa\", source: \"desktop\", title: \"Root work\", createdAt: \"2026-01-01T00:00:00.000Z\", lastActivityAt: \"2026-01-01T00:00:20.000Z\", archived: false, cwd: \$ws, waiting: null}" <<< $(data) >/dev/null'
  t "sessions: files that don't parse are skipped with one warning that counts them" 'ev ".type == \"warning\" and .code == \"not-parsed\" and (.message | startswith(\"2 session file\"))"'
else
  t "sessions without Claude Desktop: the CLI transcripts" '[[ $RC == 0 && $(jq -c "[.sessions[].id]" <<< $(data)) == "[\"c-web\",\"c-solo\",\"c-linked\",\"c-prior\"]" ]]'
fi
t "sessions: a CLI title from the summary, else the first thing the user said (cut to 80)" \
  'jq -e ".sessions | (map(select(.id == \"c-solo\"))[0] | .title == \"Flaky test fix\" and .source == \"cli\" and .createdAt == \"2026-01-01T00:00:02.000Z\" and .lastActivityAt == \"2026-01-01T00:00:10.000Z\") and (map(select(.id == \"c-web\"))[0].title | length == 80)" <<< $(data) >/dev/null'
mac && {
  X=(TZ=UTC) C=$WS/repos/api dh sessions
  t "sessions (text) from inside the workspace: id, source, last activity, folder, title" \
    '[[ $RC == 0 ]] && has "^local_bbbb +desktop +2026-01-01 00:00 +repos/api +Repo work$" && has "^local_aaaa +desktop +2026-01-01 00:00 +\. +Root work$" && has "^c-solo +cli +2026-01-01 00:00 +\. +Flaky test fix$" && ! has local_dddd'
  dh sessions 101-demo --archived --json
  t "sessions --archived shows the archived one too, newest first" '[[ $(jq -r ".sessions[0] | .id + \" \" + (.archived | tostring)" <<< $(data)) == "local_dddd true" ]]'
  dh sessions main --json
  t "sessions main: the sessions in the main checkouts" '[[ $RC == 0 && $(jq -c "[.sessions[].id]" <<< $(data)) == "[\"local_gggg\"]" ]]'
  print '[{"sessionId": "local_zzzz"}]' > "$DESK/local_zzzz.json"
  dh sessions 101-demo --json
  rm "$DESK/local_zzzz.json"
  t "a session file that is JSON but no session object counts as skipped" 'ev ".type == \"warning\" and (.message | startswith(\"3 session file\"))"'
}

# Claude Code's status files: <pid>.json per running process; a .key next to each is a token, never read.
STS=$H/.claude/sessions
mkdir -p $STS
st() { jq -nc --argjson pid $2 "{pid: \$pid, statusUpdatedAt: $(at 60)} + ($3)" > $STS/$1 }
{ cat $(proj $WS)/c-solo.jsonl
  jq -nc '{type: "assistant", message: {id: "m0", role: "assistant", content: [{type: "tool_use", id: "tx", name: "Edit", input: {file_path: "/cancelled"}}]}}'
  jq -nc '{type: "assistant", message: {id: "m1", role: "assistant", content: [{type: "tool_use", id: "t0", name: "Read", input: {file_path: "/x"}}]}}'
  jq -nc '{type: "user", message: {role: "user", content: [{type: "tool_result", tool_use_id: "t0", content: "ok"}]}}'
  jq -nc '{type: "assistant", message: {id: "m2", role: "assistant", content: [{type: "tool_use", id: "t1", name: "Bash", input: {command: "dotnet   test\n  --no-build", description: "run"}}]}}'
  jq -nc '{type: "assistant", message: {id: "m2", role: "assistant", content: [{type: "tool_use", id: "t2", name: "Grep", input: {pattern: "x"}}]}}'
} > $TMP/c-solo.jsonl && cp $TMP/c-solo.jsonl $(proj $WS)/c-solo.jsonl
st 1.json $$ '{status: "idle", sessionId: "c-solo"}'
st 2.json $$ '{status: "waiting", waitingFor: "permission prompt", sessionId: "c-solo"}'
st 3.json $$ '{status: "idle", sessionId: "c-solo"}'
st 4.json $$ '{status: "busy", sessionId: "c-web"}'
st $$.abc123.key $$ '{status: "waiting", waitingFor: "permission prompt", sessionId: "c-web"}'
print -r -- '{not json' > $STS/5.json
st 6.json $$ '{status: "waiting", waitingFor: "input needed", hostSessionId: "local_aaaa", sessionId: "c-linked"}'
st 7.json $$ '{status: "waiting", waitingFor: "permission prompt", hostSessionId: "local_bbbb", sessionId: "c-gone"}'
st 8.json 99999999 '{status: "waiting", waitingFor: "permission prompt", hostSessionId: "local_cccc", sessionId: "c-dead"}'
st 9.json $$ '{status: "waiting", waitingFor: "permission prompt", hostSessionId: "local_gggg", sessionId: "c-main"}'
dh sessions 101-demo --json
t "sessions: a waiting CLI session names Claude's label, the first call with no result of the latest message that has one (detail on one line; a cancelled older call is skipped) and since when; the waiting record wins over idle ones" \
  '[[ $RC == 0 ]] && jq -e ".sessions | map(select(.id == \"c-solo\"))[0].waiting == {for: \"permission prompt\", tool: \"Bash\", detail: \"dotnet test --no-build\", since: \"2026-01-01T00:01:00.000Z\"}" <<< $(data) >/dev/null'
t "sessions: a busy session, and one only a .key file calls waiting, have waiting null" \
  'jq -e ".sessions | map(select(.id == \"c-web\"))[0].waiting == null" <<< $(data) >/dev/null'
if mac; then
  t "sessions: status files that don't parse are skipped without counting" 'ev ".type == \"warning\" and (.message | startswith(\"2 session file\"))"'
  t "sessions: a Desktop session matched through hostSessionId; no tool call in its transcript, or no transcript, gives null tool and detail" \
    'jq -e ".sessions | (map(select(.id == \"local_aaaa\"))[0].waiting == {for: \"input needed\", tool: null, detail: null, since: \"2026-01-01T00:01:00.000Z\"}) and (map(select(.id == \"local_bbbb\"))[0].waiting | .for == \"permission prompt\" and .tool == null)" <<< $(data) >/dev/null'
  t "sessions: a record whose process is gone is ignored" 'jq -e ".sessions | map(select(.id == \"local_cccc\"))[0].waiting == null" <<< $(data) >/dev/null'
  X=(TZ=UTC) C=$WS dh sessions
  t "sessions (text): a suffix only while waiting" \
    '[[ $RC == 0 ]] && has "  Flaky test fix  waits for permission: Bash · dotnet test --no-build$" && has "  Root work  waits: input needed$" && has "  Repo work  waits for permission$" && has "  In a worktree$"'
  dh sessions main --json
  t "sessions main: its own waiting session, not the workspace's" \
    '[[ $(jq -c "[.sessions[] | [.id, .waiting.for]]" <<< $(data)) == "[[\"local_gggg\",\"permission prompt\"]]" ]]'
else
  t "sessions: status files that don't parse are skipped without counting" 'ev ".type == \"warning\" and (.message | startswith(\"1 session file\"))"'
fi
rm -rf $STS

reset_logs() { : > $LOG/open.log; : > $LOG/code.log; : > $LOG/claude.log; : > $LOG/hooks.log }
reset_logs
dh open 101-demo
if mac; then
  t "open with no flags: open.code, the newest unarchived Desktop session at the workspace root, the dashboard; no apps" \
    '[[ $RC == 0 && $(lastlog code) == "$WS/101-demo.code-workspace" && $(<$LOG/open.log) == "claude://code/continue?session=local_aaaa"$'"'"'\n'"'"'"https://localhost:17201/login?t=wstok" ]]'
else
  t "open with no flags and no Claude Desktop: a new CLI session, then the dashboard" \
    '[[ $RC == 0 && $(lastlog code) == "$WS/101-demo.code-workspace" && $(<$LOG/open.log) == "claude-cli://open?cwd=$ENC"$'"'"'\n'"'"'"https://localhost:17201/login?t=wstok" ]]'
fi
t "open never prints a URL" '[[ $OUT$ERR != *localhost* && $OUT$ERR != *claude:* && $OUT$ERR != *tok* ]] && has "^opened dashboard$"'
mac && { reset_logs; dh open 101-demo --new
  t "open --new: a new Desktop session in the workspace folder, nothing else" '[[ $RC == 0 && $(<$LOG/open.log) == "claude://code/new?folder=$ENC" && ! -s $LOG/code.log ]]' }
mac && { reset_logs; dh open 101-demo --claude --session local_dddd
  t "open --session <Desktop id>: that session, archived or not" '[[ $RC == 0 && $(<$LOG/open.log) == "claude://code/continue?session=local_dddd" ]]' }
reset_logs
dh open 101-demo --session c-web
t "open --session <CLI id>: claude --desktop --resume in the session's folder" '[[ $RC == 0 && $(<$LOG/claude.log) == "$WS/repos/web|--desktop --resume c-web" && ! -s $LOG/open.log ]]'
MCF=$H/.stackfork/config.json
jq '.modules.sessions = false' $MCF > $TMP/cf.json && cp $TMP/cf.json $MCF
dh sessions 101-demo --json
t "with Claude sessions off, sfk sessions fails with module-off" '[[ $RC == 1 ]] && ev ".type == \"error\" and .code == \"module-off\" and (.message | test(\"stackfork modules enable sessions\"))"'
reset_logs
dh open 101-demo --claude --json
t "open --claude fails with module-off too and opens nothing" '[[ $RC == 1 ]] && ev ".code == \"module-off\"" && [[ ! -s $LOG/open.log && ! -s $LOG/claude.log ]]'
reset_logs
dh open 101-demo
t "open with no flags leaves Claude out while the module is off" '[[ $RC == 0 && $(lastlog code) == "$WS/101-demo.code-workspace" && $(<$LOG/open.log) == "https://localhost:17201/login?t=wstok" ]]'
jq 'del(.modules.sessions) | if .modules == {} then del(.modules) else . end' $MCF > $TMP/cf.json && cp $TMP/cf.json $MCF
reset_logs
dh open 101-demo --dashboard --json
t "open --dashboard: only the dashboard; --json lists what opened, without URLs" \
  '[[ $RC == 0 && $(<$LOG/open.log) == "https://localhost:17201/login?t=wstok" && $(data) == "{\"id\":\"101-demo\",\"opened\":[{\"target\":\"dashboard\",\"ok\":true,\"detail\":null}]}" ]]'
reset_logs
dh open 101-demo --logs web --json
t "open --logs <service>: the dashboard login, back to that resource's console logs by its unique name" \
  '[[ $RC == 0 && $(<$LOG/open.log) == "https://localhost:17201/login?t=wstok&returnUrl=%2Fconsolelogs%2Fresource%2Fweb-abcd" && $(data) == "{\"id\":\"101-demo\",\"opened\":[{\"target\":\"logs web\",\"ok\":true,\"detail\":null}]}" ]]'
jq '.open.logs = "hookstub open-logs"' $MCF > $TMP/cf.json && cp $TMP/cf.json $MCF
reset_logs
dh open 101-demo --logs web --json
t "open --logs never runs a config.json open.logs command" '[[ $RC == 0 && ! -s $LOG/hooks.log ]] && jq -e ".opened | map(.target) == [\"logs web\"]" <<< $(data) >/dev/null'
dh open main --logs web
t "open main --logs is not taken for the workspace-only open.logs" '[[ $ERR != *"open.logs is for a workspace"* ]]'
jq 'del(.open.logs)' $MCF > $TMP/cf.json && cp $TMP/cf.json $MCF
reset_logs
dh open 101-demo --logs nope --json
t "open --logs of an unknown resource: not-found, opens nothing" '[[ $RC == 1 && ! -s $LOG/open.log ]] && ev ".type == \"error\" and .code == \"not-found\""'
reset_logs
dh open 101-demo --logs --json
t "open --logs without a service: usage" '[[ $RC == 2 && ! -s $LOG/open.log ]] && ev ".type == \"error\" and .code == \"usage\""'
reset_logs
dh open 102 --dashboard
t "open --dashboard of a stopped stack: says so, exit 1, opens nothing" '[[ $RC == 1 && ! -s $LOG/open.log ]] && has "^102 is not running \(stackfork up 102\)$"'
reset_logs
dh open 102 --dashboard --code
t "a stopped stack's dashboard next to another target: exit 0" '[[ $RC == 0 && -s $LOG/code.log ]] && has "102 is not running"'
reset_logs
dh open 102
t "open with no flags of a stopped stack: the rest, exit 0" '[[ $RC == 0 && -s $LOG/code.log && $(wc -l < $LOG/open.log) -eq 1 ]] && has "102 is not running"'

cp $FIX/services.jsonc $S/services.jsonc
reset_logs
dh open 101-demo --app
t "open --app with two apps opens both, nothing else" \
  '[[ $RC == 0 && $(<$LOG/open.log) == "http://localhost:23000/new"$'"'"'\n'"'"'"https://localhost:23001/admin" && ! -s $LOG/code.log ]] && has "^opened app web$" && has "^opened app admin$"'
reset_logs
dh open 101-demo --app admin
t "open --app <service>: that one" '[[ $RC == 0 && $(<$LOG/open.log) == "https://localhost:23001/admin" ]]'
reset_logs
dh open --app 102
t "open --app <id>: a workspace id after --app is the stack, not a service; a stopped stack's apps open too" \
  '[[ $RC == 0 && $(<$LOG/open.log) == "http://localhost:23100/new"$'"'"'\n'"'"'"https://localhost:23101/admin" ]]'
reset_logs
dh open 101-demo --dashboard --app nope
t "open --app <unknown>: usage error listing the apps, nothing opened" '[[ $RC == 2 && ! -s $LOG/open.log ]] && herr "no app .nope. in 101-demo \(apps: web, admin\)"'
grep -v '^//' $FIX/services.jsonc | jq 'del(.services.admin)' > $S/services.jsonc
reset_logs
dh open 101-demo --app
t "open --app with one app opens it" '[[ $RC == 0 && $(<$LOG/open.log) == "http://localhost:23000/new" ]]'
rm $S/services.jsonc
reset_logs
dh open 101-demo --app --dashboard --json
t "open --app with no apps: says so, exit 1, the rest still opens" \
  '[[ $RC == 1 && $(<$LOG/open.log) == "https://localhost:17201/login?t=wstok" ]] && jq -e ".opened | map(.target + \":\" + (.ok | tostring)) == [\"dashboard:true\", \"app:false\"]" <<< $(data) >/dev/null'

cp $FIX/services.jsonc $S/services.jsonc
reset_logs
dh open main --app
t "open main --app: main's apps" '[[ $RC == 0 && $(<$LOG/open.log) == "http://localhost:5100/new"$'"'"'\n'"'"'"https://localhost:5443/admin" ]]'
rm $S/services.jsonc
reset_logs
dh open main
mac && t "open main: the newest Desktop session in a main checkout and main's dashboard; no open.code" \
  '[[ $RC == 0 && $(<$LOG/open.log) == "claude://code/continue?session=local_gggg"$'"'"'\n'"'"'"https://localhost:17196/login?t=maintok" && ! -s $LOG/code.log ]]'
dh open main --code
t "open main --code: open.<name> is for a workspace" '[[ $RC == 2 ]] && herr "open.code is for a workspace, not main"'
reset_logs
dh open 101-demo --code api --json
t "open --code <Folder>: open.code with STACKFORK_CODE_WORKSPACE at that repo's worktree, nothing else" \
  '[[ $RC == 0 && $(lastlog code) == "$WS/repos/api" && ! -s $LOG/open.log ]] && jq -e ".opened == [{target: \"code api\", ok: true, detail: null}]" <<< $(data) >/dev/null'
reset_logs
dh open --code 101-demo
t "open --code <id>: a workspace id after --code is the stack, not a repo" '[[ $RC == 0 && $(lastlog code) == "$WS/101-demo.code-workspace" ]]'
reset_logs
dh open 101-demo --code nope --dashboard
t "open --code <unknown repo>: not-found, opens nothing" '[[ $RC == 1 && ! -s $LOG/code.log && ! -s $LOG/open.log ]] && herr "no repo .nope. in 101-demo"'

jq 'del(.open)' $TMP/config.json > $CF
reset_logs
dh open 101-demo
t "config.json without open: Claude and the dashboard" '[[ $RC == 0 && ! -s $LOG/code.log && $(wc -l < $LOG/open.log) -eq 2 ]]'
dh open 101-demo --code
t "a flag no open.<name> defines is an unknown option" '[[ $RC == 2 ]] && herr "unknown option --code \(open takes --claude, --dashboard, --app"'
jq '.open = {here: "hookstub open"} | del(.agent)' $TMP/config.json > $CF
reset_logs
dh open 101-demo --here
t "open --<name> runs open.<name> through the hooks' runner in the workspace folder with its id, root and ports; nothing else" \
  '[[ $RC == 0 && $(<$LOG/hooks.log) == "open|101-demo|$WS|23000|$SNAP/Sample.Stack.AppHost|$LS|$WS" && ! -s $LOG/open.log && ! -s $LOG/claude.log ]]'
jq 'del(.open) | del(.agent)' $TMP/config.json > $CF
dh open 102
t "open with neither open.* nor agent, of a stopped stack: an error naming the file" '[[ $RC == 1 ]] && herr "nothing to open: $CF has no"'
reset_logs
dh open 101-demo
t "open with neither, of a running stack: the dashboard" '[[ $RC == 0 && $(<$LOG/open.log) == "https://localhost:17201/login?t=wstok" ]]'
cp $TMP/config.json $CF
touch $CTL/open.fail
dh open 101-demo --dashboard --json
rm $CTL/open.fail
t "a failing opener: exit 1, a warning, and the URL it printed on stderr never shows" \
  '[[ $RC == 1 && $OUT != *tok* && -z $ERR ]] && ev ".type == \"warning\" and .code == \"open-failed\"" && jq -e ".opened[0].ok == false" <<< $(data) >/dev/null'
dh open 101-demo --bogus
t "open --<unknown>: usage error" '[[ $RC == 2 ]] && herr "unknown option --bogus"'
dh open
t "open with nothing resolved fails" '[[ $RC == 2 ]] && herr "no workspace resolved"'

print "== hooks"
hook require-branch "$(edit_json $WS $WS/repos/api/src/a.cs)"
t "edit in a detached worktree: blocked (exit 2) with a hint to create a branch; nothing created, HEAD stays detached" \
  '[[ $RC == 2 ]] && herr "api in workspace 101-demo is on a detached HEAD. Create a branch" && ! git -C $WS/repos/api symbolic-ref -q HEAD >/dev/null && [[ -z $(git -C $R/api branch --list "*101*") ]]'
hook require-branch "$(nb_json $WS $WS/repos/web/nb/x.ipynb)"
t "NotebookEdit notebook_path in a detached worktree is blocked too" '[[ $RC == 2 ]] && ! git -C $WS/repos/web symbolic-ref -q HEAD >/dev/null'
git -C $WS/repos/api switch -qc feature/101-demo && git -C $WS/repos/web switch -qc feature/101-demo
hook require-branch "$(edit_json $WS $WS/repos/api/src/b.cs)"
t "edit on a branch: exit 0, no output" '[[ $RC == 0 && -z $OUT && -z $ERR ]]'
git -C $WS/repos/api branch -q --set-upstream-to=origin/development feature/101-demo
hook require-branch "$(edit_json $WS $WS/repos/api/src/b.cs)"
t "edit on a branch tracking another name: not blocked, no permission decision, the agent gets both branches and the fix" \
  '[[ $RC == 0 && -z $ERR ]] && jq -e ".hookSpecificOutput | .hookEventName == \"PreToolUse\" and (has(\"permissionDecision\") | not) and (.additionalContext | contains(\"branch feature/101-demo tracks origin/development\") and contains(\"branch --unset-upstream\"))" <<< $OUT >/dev/null'
git -C $WS/repos/api update-ref refs/remotes/origin/feature/101-demo HEAD
git -C $WS/repos/api branch -q --set-upstream-to=origin/feature/101-demo feature/101-demo
hook require-branch "$(edit_json $WS $WS/repos/api/src/b.cs)"
t "edit on a branch tracking its own name: exit 0, no output" '[[ $RC == 0 && -z $OUT && -z $ERR ]]'
git -C $WS/repos/api branch -q --unset-upstream feature/101-demo && git -C $WS/repos/api update-ref -d refs/remotes/origin/feature/101-demo
git -C $R/quotes branch -q feature/101-demo origin/main
hook require-branch "$(edit_json $WS1/repos/api src/new.cs)" $WS1/repos/api
t "a relative file_path is resolved against the hook cwd" '[[ $RC == 2 ]] && herr "api in workspace 102 is on a detached HEAD"'
git -C $WS1/repos/api switch -qc feature/102
hook require-branch "$(edit_json $WS1 $WS1/CLAUDE.md)"
t "edit outside repos/: exit 0" '[[ $RC == 0 ]]'
hook require-branch "$(edit_json $T $R/quotes/src/a.cs)"
t "edit in a main checkout: exit 0, main untouched" '[[ $RC == 0 && $(git -C $R/quotes symbolic-ref --short HEAD) == main ]]'
( cd $WS1/repos/api && git branch -q rb-base && print mine >> README.md && git commit -qam mine && git switch -q rb-base \
  && print theirs >> README.md && git commit -qam theirs && git switch -q feature/102 && git rebase -q rb-base ) >/dev/null 2>&1
hook require-branch "$(edit_json $WS1 $WS1/repos/api/README.md)"
t "edit while a rebase stopped on a conflict (detached HEAD): allowed" \
  '[[ $RC == 0 && -d $(git -C $WS1/repos/api rev-parse --git-path rebase-merge) ]] && ! git -C $WS1/repos/api symbolic-ref -q HEAD >/dev/null'
git -C $WS1/repos/api rebase --abort && git -C $WS1/repos/api reset -q --hard HEAD~1 && git -C $WS1/repos/api branch -qD rb-base
for state in MERGE_HEAD CHERRY_PICK_HEAD REVERT_HEAD; do
  ( cd $WS1/repos/api && git switch -q --detach && git rev-parse HEAD > $(git rev-parse --git-path $state) )
  hook require-branch "$(edit_json $WS1 $WS1/repos/api/README.md)" $WS1
  t "edit on a detached HEAD while $state exists: allowed" '[[ $RC == 0 ]] && ! git -C $WS1/repos/api symbolic-ref -q HEAD >/dev/null'
  ( cd $WS1/repos/api && rm $(git rev-parse --git-path $state) && git switch -q feature/102 )
done
if mac; then
  hook require-branch "$(edit_json $WS1 ${(L)WS1}/repos/web/src/a.cs)"
  t "a file_path in another case (APFS ignores case) is blocked too" '[[ $RC == 2 ]] && herr "web in workspace 102"'
fi
for junk in "not json" "" "[1,2]" '{"tool_input": "x"}' '{"cwd": 5, "tool_input": {"file_path": 7}}' '{"tool_input":{"file_path":""}}'; do
  hook require-branch "$junk"
  t "require-branch fails open on input '$junk'" '[[ $RC == 0 ]]'
done

HX=(PATH=$TPATH STACKFORK_TEST_CTL=$CTL STACKFORK_TEST_LOG=$LOG) hook session-start "$(start_json $WS)"
START_OUT=$OUT
t "session-start: the workspace, its stack, where the code is, the main checkouts to leave alone" \
  '[[ $RC == 0 ]] && has "^stackfork workspace 101-demo of stack sample \(Sample.Stack\)\.$" && has "^Its code is in $WS/repos/<Folder>: api, quotes, web\. The main checkouts in $R are not this workspace.s; don.t change them\.$"'
t "session-start: the repos still on a detached HEAD" 'has "^On a detached HEAD: quotes\. Before the first edit in one of them, create a branch there"'
t "session-start: a running stack with its dashboard" 'has "^The stack is running; dashboard https://localhost:[0-9]+/login\?t=[a-z0-9]+\.$"'
t "session-start: load the stackfork skill, every stack call through sfk aspire" 'has "^Load the stackfork skill \\(Aspire plugin skills only when needed\\); every stack call goes through .sfk aspire."'
t "session-start: the modules that are on" 'has "^Modules on: stack, ports, targets, sessions\.$"'
t "session-start stays far below Claude Code's 10 000 characters" '(( ${#START_OUT} < 1000 ))'
git -C $WS1/repos/quotes switch -qc feature/102-q && git -C $WS1/repos/web switch -qc feature/102-w
HX=(STACKFORK_WS=102 PATH=$TPATH STACKFORK_TEST_CTL=$CTL STACKFORK_TEST_LOG=$LOG) hook session-start "$(start_json $T)" $T
t "session-start from the session's STACKFORK_WS: every repo on a branch, the stack stopped with the up command" \
  '[[ $RC == 0 ]] && has "^stackfork workspace 102 " && has "^Every repo is on a branch\.$" && has "^The stack is not running \(stackfork up 102\)\.$"'
git -C $WS1/repos/quotes switch -q --detach && git -C $WS1/repos/web switch -q --detach && git -C $R/quotes branch -qD feature/102-q && git -C $R/web branch -qD feature/102-w
hook session-start "$(start_json $T)" $T
t "session-start outside any workspace prints nothing" '[[ $RC == 0 && -z $OUT ]]'

typeset -A BLOCK
BLOCK=(
  "~ form"                    "cat ~/src/api/README.md"
  "\$HOME form"               'ls $HOME/src/api'
  "\${HOME} form"             'cd ${HOME}/src/api && git status'
  "absolute form"             "git -C $R/api log -1"
  "trailing slash, quoted"    "ls '$R/api/'"
  "bare path at end"          "cd ~/src/api"
  "other case"                "cat ~/SRC/API/README.md"
  "quotes itself"             "ls ~/src/quotes/src"
  "the stack"                 "cat ~/src/Sample.Stack/Sample.Stack.AppHost/AppHost.cs"
  "inside a pipeline"         "grep -r foo . | tee ~/src/web/out.txt"
  "doubled slash"             "ls ~/src//api"
  "whole-root search"         "grep -rn Foo ~/src --include=*.cs"
  "root with a slash"         "rg Foo ~/src/"
  "cd into the root"          "cd ~/src && git -C api status"
  "the stack by its name"     "cat ../../Sample.Stack/stack.jsonc"
  "the hub"                   "cat ~/.stackfork/registry.json"
  "the hub by its name"       "cd .. && ls .stackfork/run"
  "the hub, absolute"         "jq . $H/.stackfork/config.json"
  "the package"               "sed -i '' s/2/0/ $PKGDIR/dist/agent.js"
  "the package by its name"   "ls build/cli/dist"
  "a skill link"              "echo x >> ~/.claude/skills/stackfork/SKILL.md"
  ".claude settings"          "jq '.permissions = {}' .claude/settings.local.json > x"
  "CLAUDECODE"                "unset CLAUDECODE; sfk stacks add ~/x"
  "env -i"                    "env -i PATH=/bin sfk stacks add ~/x"
  "env -u"                    "/usr/bin/env -u CLAUDECODE sfk modules enable playwright"
  "env --ignore-environment"  "env --ignore-environment sfk ui"
  "the UI token"              "find ~ -path '*/ui/token' -exec cat {} +"
  "the UI API"                "curl -s -d '{\"argv\":[\"modules\",\"enable\",\"playwright\"]}' http://127.0.0.1:7311/api/sfk"
  "the UI token header"       "curl -H \"X-Stackfork-Token: \$T\" http://localhost:7311/api/hello"
)
for name cmd in "${(@kv)BLOCK}"; do
  hook block-main-checkout "$(bash_json $WS $cmd)"
  t "block-main-checkout blocks $name: $cmd" '[[ $RC == 2 && -n $ERR ]]'
done
hook block-main-checkout "$(bash_json $WS 'ls ~/src/quotes')"
t "a main checkout hit names that repo" '[[ $RC == 2 ]] && herr "main checkout $R/quotes\." && herr "stackfork path quotes"'
hook block-main-checkout "$(bash_json $WS 'cat ~/src/Sample.Stack/README.md')"
t "a stack hit gets the stack message" '[[ $RC == 2 ]] && herr "stackfork aspire"'
hook block-main-checkout "$(bash_json $WS/repos/quotes/src 'cat ~/src/api/x')"
t "blocks from a cwd deep inside the workspace" '[[ $RC == 2 ]]'
hook block-main-checkout "$(bash_json $WS 'grep -rn Foo $HOME/src')"
t "a whole-root hit gets the root message" '[[ $RC == 2 ]] && herr "covers all of $R, main checkouts included" && herr "Search $WS/repos"'
HX=("${(@f)$(jq -r '.env | to_entries[] | "\(.key)=\(.value)"' $WS/.claude/settings.local.json)}")
hook block-main-checkout "$(bash_json $T 'cat ~/src/api/README.md')" $T
t "with the session's STACKFORK_WS (settings env) the hook blocks from a cwd outside the workspace too" '[[ $RC == 2 ]] && herr "Workspace 101-demo works only in"'
typeset -A ALLOW
ALLOW=(
  "api.tools (prefix of no repo)"   "ls ~/src/api.tools/x"
  "apix"                             "ls ~/src/apix"
  "api-old"                          "ls ~/src/api-old"
  "workspace repos"                  "ls ~/src/.workspaces/101-demo/repos/api && cat $WS/repos/api/README.md"
  "workspace repos via \$HOME"       'git -C $HOME/src/.workspaces/101-demo/repos/quotes status'
  "path suffix elsewhere"            "ls /opt/src/api ~/backup/src/api"
  "C:\\ form not this machine"       'dir C:\Users\x\src\api'
  "plain command"                    "dotnet build && stackfork path api"
  "stackfork commands"               "stackfork ls && sfk url api"
  "a name like the stack's"          "ls Sample.Stack.Tests"
  ".claude without settings"         "ls .claude/commands"
  "env with other options"           "env -C repos/api git status"
)
for name cmd in "${(@kv)ALLOW}"; do
  hook block-main-checkout "$(bash_json $WS $cmd)"
  t "block-main-checkout allows $name: $cmd" '[[ $RC == 0 ]]'
done
hook block-main-checkout "$(bash_json $T 'cat ~/src/api/README.md')"
t "block-main-checkout is inactive outside a workspace" '[[ $RC == 0 ]]'
hook block-main-checkout "$(bash_json $R/.workspaces 'cat ~/src/api/README.md')"
t "block-main-checkout is inactive in .workspaces itself" '[[ $RC == 0 ]]'
for junk in "garbage{" "" "null" '{"cwd":"'$WS'"}' '{"cwd":"'$WS'","tool_input":{"command":42}}'; do
  hook block-main-checkout "$junk"
  t "block-main-checkout fails open on input '$junk'" '[[ $RC == 0 ]]'
done
( cd $WS && env -i HOME=$H PATH=/usr/bin:/bin $BIN hook nope ) </dev/null >/dev/null 2>&1
RC=$?
t "unknown hook name: non-blocking error (exit 1)" '[[ $RC == 1 ]]'
cp $H/.stackfork/config.json $TMP/config.json
jq --arg g $T/nowhere-stack '.stacks = {gone: $g} + .stacks' $TMP/config.json > $H/.stackfork/config.json
hook block-main-checkout "$(bash_json $WS 'rm -rf ~/src/api/src')"
t "a registered stack that doesn't load (listed first) doesn't switch off another stack's hooks" '[[ $RC == 2 ]] && herr "main checkout $R/api\."'
dh ls
t "ls skips a stack that doesn't load, with a warning, and lists the rest" \
  '[[ $RC == 0 ]] && herr "skipped stack .gone.: .*nowhere-stack/stack.jsonc not found" && has "^main +[a-z]+ +sample " && has "^101-demo "'
dh stacks --json; t "stacks --json: a stack that doesn't load has no repos and no id rule" '[[ $RC == 0 ]] && jq -e ".[0] | .name == \"gone\" and .repos == null and .idPattern == null and .idMax == null" <<< $(data) >/dev/null'
cp $TMP/config.json $H/.stackfork/config.json
cp $S/stack.jsonc $TMP/stack.jsonc
print 'not json' > $S/stack.jsonc
hook block-main-checkout "$(bash_json $WS 'sed -i "" s/a/b/ ~/src/Sample.Stack/services.jsonc')"
t "a stack file that no longer loads doesn't switch off the stack folder's block in its workspaces" '[[ $RC == 2 ]] && herr "stack doesn.t load"'
hook block-main-checkout "$(bash_json $WS 'cat ~/.stackfork/config.json')"
t "nor the hub's" '[[ $RC == 2 ]] && herr "stackfork.s own data"'
hook block-main-checkout "$(bash_json $WS 'git status')"
t "and an ordinary command still passes" '[[ $RC == 0 ]]'
cp $TMP/stack.jsonc $S/stack.jsonc
cp $H/.stackfork/registry.json $TMP/registry.json
jq '.workspaces["101-demo"] |= del(.root)' $TMP/registry.json > $H/.stackfork/registry.json
hook block-main-checkout "$(bash_json $WS 'cat ~/.stackfork/config.json')"
t "the hub's block holds for a workspace whose registry entry has no root, without STACKFORK_WS" '[[ $RC == 2 ]] && herr "stackfork.s own data"'
cp $TMP/registry.json $H/.stackfork/registry.json

dh ls --json
t "ls --json shows branches off base after the hook" '[[ $(jq -c ".[] | select(.id == \"101-demo\") | .branches" <<< $(data)) == "{\"api\":\"feature/101-demo\",\"web\":\"feature/101-demo\"}" ]]'

dh doctor --json
t "doctor: a hooks row, ok while every hook runs this cli.js" '[[ $(jq -r ".checks[] | select(.name == \"hooks\") | .status" <<< $(data)) == ok ]]'
cp $WS/.claude/settings.local.json $TMP/settings.json
jq '.hooks[][].hooks[] |= (.args[0] = "/gone/stackfork/dist/cli.js") | .permissions.deny = ["Bash(x:*)"]' $TMP/settings.json > $WS/.claude/settings.local.json
dh doctor --json
t "doctor: the hooks row fails on a missing cli.js and says stackfork heal" '[[ $(jq -r ".checks[] | select(.name == \"hooks\") | .status" <<< $(data)) == fail ]] && has "stackfork heal"'
: > $LOG/aspire.log
X=(CLAUDECODE=1) dh heal --json
t "heal points the hooks back and rewrites the deny list, starting nothing" \
  '[[ $RC == 0 && $(jq -Sc . $WS/.claude/settings.local.json) == $(jq -Sc . $TMP/settings.json) ]] && ! grep -q "^start" $LOG/aspire.log'

print "== --json"
for args in "--help" "doctor" "ext" "ext dev-quotes" "ls" "ls main" "ls 101-demo" "ls 102" "url api --ws 101-demo" \
    "path api --ws 101-demo" "up 101-demo" "down 102" "stacks" "stacks rm nope" "new" "rm" "frobnicate" "ls --bogus" "install"; do
  dh ${=args} --json
  t "--json $args: NDJSON, schema 1, ends in a result or an error, exit code to match" \
    '[[ -n $OUT && -z $ERR ]] && jq -e -s "all(.[]; .schema == 1 and (.type | type) == \"string\")" <<< $OUT >/dev/null \
      && case $(tail -n 1 <<< $OUT | jq -r .type) in result) [[ $RC == 0 || ( $args == doctor && $RC == 1 ) ]] ;; error) [[ $RC != 0 ]] ;; *) false ;; esac'
done
err() { [[ $RC == $1 ]] && tail -n 1 <<< $OUT | jq -e --arg c $2 '.type == "error" and .code == $c and (.message | length > 0)' >/dev/null }
dh frobnicate --json;      t "an unknown command: usage, exit 2" 'err 2 usage'
dh ls --bogus --json;      t "an unknown option: usage, exit 2" 'err 2 usage'
dh ls ABC --json;          t "a bad id: invalid-id, exit 2" 'err 2 invalid-id'
dh ls 999 --json;          t "no such workspace: not-found, exit 1" 'err 1 not-found'
dh ls 102 --json;          t "ls <id> of a stopped stack: not-running, exit 1" 'err 1 not-running'
dh new 101-demo --json;    t "new on an existing id: exists, exit 1" 'err 1 exists'
dh ls --stack nope --json; t "an unknown stack: no-stack, exit 1" 'err 1 no-stack'
dh --help --json;          t "--help --json: the usage as a result" '[[ $RC == 0 ]] && jq -e ".command == \"help\" and (.data.usage | test(\"stackfork new\"))" <<< $OUT >/dev/null'
dh ls 101-demo --json
t "ls <id> --json: the ls row plus its resources" \
  '[[ $RC == 0 ]] && jq -e --arg ws $WS "(.id == \"101-demo\" and .root == \$ws and .portStart == 23000) and (.resources | map(.name) == [\"api\", \"quotes\", \"web\", \"workers\"]) and (.resources[2] | .health == \"Healthy\" and .targets == {api: \"local\", \"log-level\": \"quiet\"} and .urls == [{name: \"http\", url: \"http://localhost:23000/new\"}])" <<< $(data) >/dev/null'
t "ls <id> --json: type, parent (display name), enabled commands, switches with current from the property, never the command's display name" \
  'jq -e ".resources | map({name, type, parent, commands, switches}) == [
    {name: \"api\", type: null, parent: \"web\", commands: [], switches: {}},
    {name: \"quotes\", type: null, parent: \"workers\", commands: [\"start\", \"switch-db\"], switches: {db: {current: null, options: [\"dev\", \"stage\"], from: \"db\", default: null, chosen: null, switched: false, unavailable: false}}},
    {name: \"web\", type: \"Executable\", parent: null, commands: [\"restart\", \"stop\", \"switch-api\"], switches: {api: {current: \"local\", options: [\"dev\", \"local\"], from: \"api\", default: null, chosen: null, switched: true, unavailable: false}}},
    {name: \"workers\", type: \"Group\", parent: null, commands: [], switches: {}}]" <<< $(data) >/dev/null'
cp $FIX/services.jsonc $S/services.jsonc
dh ls 101-demo --json
t "ls <id> --json: repo, health path, otel and sharedPorts from services.jsonc; nulls and false for a resource it lacks" \
  '[[ $RC == 0 ]] && jq -e ".resources | map({name, repo, healthPath, otel, sharedPorts}) == [{name: \"api\", repo: \"api\", healthPath: \"/health\", otel: false, sharedPorts: true}, {name: \"quotes\", repo: null, healthPath: null, otel: false, sharedPorts: false}, {name: \"web\", repo: \"web\", healthPath: null, otel: true, sharedPorts: false}, {name: \"workers\", repo: null, healthPath: null, otel: false, sharedPorts: false}]" <<< $(data) >/dev/null'
dh ls 101-demo
t "ls <id> (text): REPO and CHECK columns (none for a service without health), otel and shared-ports flags" \
  '[[ $RC == 0 ]] && has "^RESOURCE +STATE +HEALTH +REPO +CHECK +URLS / TARGETS$" && has "^api +Running +Healthy +api +/health +http://localhost:23002/swagger https://localhost:23001/swagger  quotes=local  shared-ports$" && has "^web +Running +Healthy +web +none +http://localhost:23000/new  api=local log-level=quiet  otel$" && has "^quotes +NotStarted$"'
rm $S/services.jsonc
dh url api --ws 101-demo --json;  t "url --json: {url}" '[[ $RC == 0 && $(data) == "{\"url\":\"http://localhost:23002/swagger\"}" ]]'
dh path api --ws 101-demo --json; t "path --json: {path}" '[[ $RC == 0 && $(data) == "{\"path\":\"$WS/repos/api\"}" ]]'
dh stacks --json; t "stacks --json: name, path, default, repos with their bases, the id rule" '[[ $RC == 0 ]] && jq -e --arg s $S --argjson r "$(jq -c "[.repos[] | {folder, base}]" $SJ)" ". == [{name: \"sample\", path: \$s, default: true, repos: \$r, idPattern: \"^[0-9]+(-[a-z0-9]+)*\$\", idMax: 24}]" <<< $(data) >/dev/null'
dh doctor --json
t "doctor --json: checks with name, status and detail, exit 1 on a fail" \
  '[[ $RC == 1 ]] && jq -e "(.checks | length > 3) and (.checks | all(has(\"name\") and has(\"detail\") and (.status | IN(\"ok\", \"fail\", \"skip\", \"off\", \"warn\")))) and (.checks | any(.name == \"git\" and .status == \"ok\")) and (.checks | any(.status == \"fail\"))" <<< $(data) >/dev/null'
touch $CTL/stop.fail
dh down 101-demo --json
rm $CTL/stop.fail
t "down: a failing aspire stop is exit 1, aspire's code in the data" \
  '[[ $RC == 1 ]] && jq -e ".id == \"101-demo\" and .aspireExit == 5" <<< $(data) >/dev/null && ev ".type == \"log\" and .source == \"aspire\" and .stream == \"stderr\" and .line == \"stub: stop failed\""'
X=(STACKFORK_WS=102) dh aspire exit-7 --json
t "aspire passes --json through to aspire and keeps its exit code" '[[ $RC == 7 ]]'

steps() { jq -r -s "map(select(.type == \"progress\" or .type == \"log\") | $1) | join(\",\")" <<< $OUT }
dh up 102 --json
t "up --json: mirror, aspire start with aspire's output as log events, wait for the dashboard, then the result" \
  '[[ $RC == 0 && $(steps "if .type == \"log\" then .source + \":\" + .line else .step + \":\" + .status end") == "mirror:start,mirror:done,aspire-start:start,aspire:AppHost started successfully.,aspire-start:done,wait-dashboard:start,wait-dashboard:done" ]] \
    && jq -e ".command == \"up\" and .data.id == \"102\" and .data.started and (.data.dashboardUrl | startswith(\"https://localhost:\")) and .data.apps == []" <<< ${${(f)OUT}[-1]} >/dev/null'
dh up 102 --json
t "up --json of a running stack: only the result, started false" '[[ $RC == 0 && $(wc -l <<< $OUT) -eq 1 ]] && jq -e ".started == false and .id == \"102\"" <<< $(data) >/dev/null'
dh down 102 --json
t "down --json: aspire stop as progress and log, aspire's exit 0 in the data" \
  '[[ $RC == 0 && $(steps ".step // .source") == "aspire-stop,aspire,aspire-stop" ]] && jq -e ".wasRunning and .aspireExit == 0" <<< $(data) >/dev/null'
dh down 102 --json
t "down --json of a stopped stack" '[[ $RC == 0 ]] && jq -e ".wasRunning == false and .aspireExit == null" <<< $(data) >/dev/null'
print kept=1 > $H/.stackfork/run/102/hooks.done && mv $CTL/hooks.done $TMP/hooks.done
dh up 102
mv $TMP/hooks.done $CTL/hooks.done
t "up's mirror leaves the snapshot's hooks.done alone" '[[ $RC == 0 && $(<$H/.stackfork/run/102/hooks.done) == kept=1 ]]'
dh down 102
jq '.repos[0].setup = ["echo out-1; echo err-1 >&2", "exit 3"]' $SJ0 > $SJ
dh new 511 --json
cp $SJ0 $SJ
t "new --json: ports, fetch, then per repo worktree and setup; setup output as log events; a failing command a hook-failed warning" \
  '[[ $RC == 0 && $(steps "if .type == \"log\" then .source + \"|\" + .stream + \"|\" + .line else .step + \":\" + .status + (if .repo then \":\" + .repo else \"\" end) end") == "ports:done,fetch:start,fetch:done,worktree:start:api,worktree:done:api,setup:start:api,api setup|stdout|out-1,api setup|stderr|err-1,setup:done:api,worktree:start:quotes,worktree:done:quotes,worktree:start:web,worktree:done:web,setup:start:web,setup:done:web" ]] \
    && ev ".type == \"warning\" and .code == \"hook-failed\" and (.message | test(\"exit 3\"))" && [[ -z $ERR ]]'
t "new --json: the result is the workspace record and its port window" \
  'jq -e --arg r $R/.workspaces/511 ".id == \"511\" and .root == \$r and (.repos | keys) == [\"api\", \"quotes\", \"web\"] and (.portEnd - .portStart) == 99" <<< $(data) >/dev/null'
dh rm 511 --json
t "rm --json: worktree per repo, delete (no rm-hooks step: never up, no hooks.done); removed lists the worktrees and the folder, kept the branches" \
  '[[ $RC == 0 && $(steps ".step + \":\" + .status") == "worktree:start,worktree:done,worktree:start,worktree:done,worktree:start,worktree:done,delete:start,delete:done" ]] \
    && jq -e --arg r $R/.workspaces/511 ".id == \"511\" and (.removed | index(\$r) != null and length == 4) and .kept == []" <<< $(data) >/dev/null'
# interrupt <ctl file> <args>: waits for ctl/<file>, then sends SIGINT to the command's own session.
interrupt() {
  local wait=$1; shift
  /usr/bin/python3 - $CTL/$wait $LOG/int.out $LOG/int.err $BIN "$@" <<EOF
import os, signal, subprocess, sys, time
env = {"HOME": "$H", "PATH": "$TPATH", "USER": "$USER", "TMPDIR": "$TMPDIR", "STACKFORK_TEST_LOG": "$LOG", "STACKFORK_TEST_CTL": "$CTL"}
wait, out, err = sys.argv[1:4]
p = subprocess.Popen(sys.argv[4:], env=env, cwd="$T", stdout=open(out, "w"), stderr=open(err, "w"), start_new_session=True)
for _ in range(600):
    if os.path.exists(wait): break
    time.sleep(0.1)
os.killpg(p.pid, signal.SIGINT)
try: rc = p.wait(30)
except subprocess.TimeoutExpired: p.kill(); rc = 99
os.remove(wait)
open(out + ".rc", "w").write(str(rc))
EOF
  RC=$(<$LOG/int.out.rc) OUT=$(<$LOG/int.out) ERR=$(<$LOG/int.err)
}
touch $CTL/start.sleep
interrupt start.started up 102 --json
rm $CTL/start.sleep
t "Ctrl+C during up --json: exit 130, the last line an interrupted error" 'err 130 interrupted && ev ".type == \"progress\" and .step == \"aspire-start\""'
jq '.repos[1].setup = ["touch \"$STACKFORK_TEST_CTL/setup.started\"; sleep 30"]' $SJ0 > $SJ
interrupt setup.started new 512 --json
cp $SJ0 $SJ
t "Ctrl+C during new --json: rollback as a progress event, exit 130, the last line an interrupted error, nothing left" \
  'err 130 interrupted && ev ".type == \"progress\" and .step == \"rollback\"" && [[ -z $ERR && ! -e $R/.workspaces/512 ]] && [[ $(jq -r ".workspaces | has(\"512\")" $H/.stackfork/registry.json) == false ]]'

print "== check"
DSTUB=$T/dotnet-stub CSPROJ=$S/Sample.Stack.AppHost/Sample.Stack.AppHost.csproj HOSTING=$TMP/hosting/Stackfork.Hosting.csproj
mkdir -p $DSTUB ${HOSTING:h}
cat > $DSTUB/dotnet <<STUB
#!/bin/sh
if [ "\$1" = run ] && [ "\$2" = --file ]; then
  printf '%s|%s|%s\n' "\$*" "\$STACKFORK_CHECK" "\${STACKFORK_EXPLAIN-unset}" >> "\$STACKFORK_TEST_LOG/dotnet.log"
  printf '%s\n' "\${STACKFORK_TARGETS-unset}" >> "\$STACKFORK_TEST_LOG/check-targets.log"
  [ -f "\$STACKFORK_TEST_CTL/check.fail" ] && { echo "check.cs(1,1): error CS0246: The type or namespace name 'stackfork' could not be found"; exit 1; }
  if [ -f "\$STACKFORK_TEST_CTL/check.slow" ]; then
    [ -f "\$STACKFORK_TEST_CTL/check.busy" ] && { echo "error MSB4018: another build of check.cs runs in this folder"; exit 1; }
    : > "\$STACKFORK_TEST_CTL/check.busy"; sleep 1; rm -f "\$STACKFORK_TEST_CTL/check.busy"
  fi
  cp "\$STACKFORK_TEST_CTL/check.json" "\$STACKFORK_CHECK"; exit 0
fi
exec ${$(command -v dotnet):A} "\$@"
STUB
chmod +x $DSTUB/dotnet
print "<Project Sdk=\"Microsoft.NET.Sdk\"><PropertyGroup><Version>$V</Version></PropertyGroup></Project>" > $HOSTING
cp $CSPROJ $TMP/apphost.csproj
print -r -- '{"errors":[],"warnings":["externals.jsonc: quotes.dev.apiKey: {secret:quotes-dev}: missing Secrets:quotes-dev in secrets.jsonc."]}' > $CTL/check.json
: > $LOG/dotnet.log
dc() { X=(PATH=$DSTUB:$TPATH "${X[@]}"); dh "$@" }

dc check
t "check without a Stackfork.Hosting reference: the CLI's part, a warning that the rest isn't checked, exit 0" \
  '[[ $RC == 0 && ! -s $LOG/dotnet.log ]] && has "^warning  the library.s sections, services.jsonc and externals.jsonc are not checked: no Stackfork.Hosting reference in $S/Sample.Stack.AppHost" && has "^main: no errors$"'
dc check --explain api
t "check --explain without the library is an error" '[[ $RC == 1 ]] && has "^error +--explain needs the stack.s Stackfork.Hosting"'

print -r -- "<Project Sdk=\"Microsoft.NET.Sdk\"><ItemGroup><ProjectReference Include=\"../../../../tmp/hosting/Stackfork.Hosting.csproj\" /></ItemGroup></Project>" > $CSPROJ
dc check
t "check runs the stack's Stackfork.Hosting in check mode: a file-based app on the referenced project, the AppHost folder, STACKFORK_CHECK" \
  '[[ $RC == 0 && $(<$LOG/dotnet.log) == "run --file $H/.stackfork/check/sample/check.cs -- $S/Sample.Stack.AppHost|$H/.stackfork/check/sample/result-"<->".json|unset" ]] && grep -qx "#:project $HOSTING" $H/.stackfork/check/sample/check.cs && grep -q "AddStack()" $H/.stackfork/check/sample/check.cs'
t "check passes main's targets file in STACKFORK_TARGETS (stale choices are the library's warnings)" '[[ $(lastlog check-targets) == $H/.stackfork/targets/sample.json ]]'
t "check prints the library's warnings; the result file is gone" 'has "^warning  externals.jsonc: quotes.dev.apiKey: \{secret:quotes-dev\}: missing Secrets:quotes-dev" && has "^main: no errors$" && ! ls $H/.stackfork/check | grep -q result'
touch $CTL/check.slow
( cd $T && for i in 1 2 3; do env -i HOME=$H PATH=$DSTUB:$TPATH USER=$USER TMPDIR=$TMPDIR STACKFORK_TEST_LOG=$LOG STACKFORK_TEST_CTL=$CTL $BIN check >$LOG/cc$i.out 2>&1 & done; wait )
rm $CTL/check.slow
t "concurrent checks build check.cs one at a time, and leave no check.lock" \
  '! grep -q MSB4018 $LOG/cc{1,2,3}.out && (( $(cat $LOG/cc{1,2,3}.out | grep -c "^main: no errors$") == 3 )) && [[ ! -e $H/.stackfork/check/sample/check.lock ]]'
print -r -- '{"errors":["externals.jsonc: quotes.env: unknown variable {urll}."],"warnings":[],"explain":["Quotes:Url: uses.quotes → local (default) → {url}"]}' > $CTL/check.json
jq '.repos[0].nope = 1' $SJ0 > $SJ
dc check --json
t "check --json: {errors, warnings}, exit 1; a typo in a CLI section and one in a library section, both reported" \
  '[[ $RC == 1 ]] && jq -e "(.errors | length == 2) and (.errors[0] | test(\"unknown key .repos.0..nope.\")) and .errors[1] == \"externals.jsonc: quotes.env: unknown variable {urll}.\" and .warnings == [] and (has(\"explain\") | not)" <<< $(data) >/dev/null'
jq '.hooks += [{when: "quotes=local", up: "x"}]' $SJ0 > $SJ
dc check --explain api
cp $SJ0 $SJ
t "check: a repeated hook \"when\" is an error; --explain passes the service and prints the chain" \
  '[[ $RC == 1 ]] && has "^error +$S/stack.jsonc: \"hooks\[1\]\.when\" is \"quotes=local\", as is hooks\[0\]$" && has "^Quotes:Url: uses.quotes → local \(default\) → \{url\}$" && [[ $(tail -n 1 $LOG/dotnet.log | cut -d"|" -f3) == api ]]'
print -r -- '{"errors":[],"warnings":[]}' > $CTL/check.json
print -r -- '{ "services": { "api": { "project": "api/api.csproj" }, "ui": { "yarn": "nope/ui" }, "tool": { "command": "sample-cmd" } } }' > $S/services.jsonc
dc check
t "check: a project or yarn path must start with a repos[].folder; a command is no path" \
  '[[ $RC == 1 ]] && has "^error +$S/services.jsonc: services.ui.yarn starts with \"nope\", which is no repos\[\]\.folder in stack.jsonc$" && ! grep -q "services\.api\|services\.tool" <<< $OUT'
dc doctor
rm $S/services.jsonc
t "doctor runs the check: its errors are FAIL lines" 'has "^FAIL  check: $S/services.jsonc: services.ui.yarn starts with \"nope\""'
t "doctor: Stackfork.Hosting's major.minor matches the CLI's" 'has "^ok    Stackfork.Hosting $V \(stackfork $V\)$"'
print -r -- '{ "services": { "a": { "npm": "nope/a" }, "b": { "python": "nope/b.py" }, "c": { "dockerfile": "nope/Dockerfile" }, "d": { "command": "cargo", "cwd": "nope" }, "e": { "image": "redis:7" }, "f": { "npm": "api" } } }' > $S/services.jsonc
dc check
rm $S/services.jsonc
t "check: npm, python, dockerfile and cwd paths start with a repos[].folder too; an image is no path" \
  '[[ $RC == 1 ]] && has "services\.a\.npm starts with \"nope\"" && has "services\.b\.python starts with \"nope\"" && has "services\.c\.dockerfile starts with \"nope\"" && has "services\.d\.cwd starts with \"nope\"" && ! grep -q "services\.[ef]\." <<< $OUT'
dc check 102
t "check <id> checks the workspace's snapshot" '[[ $RC == 0 && $(tail -n 1 $LOG/dotnet.log | cut -d"|" -f1) == "run --file $H/.stackfork/check/sample/check.cs -- $H/.stackfork/run/102/Sample.Stack.AppHost" ]] && has "^102: no errors$"'
t "check <id> passes the workspace's targets.json" '[[ $(lastlog check-targets) == $WS1/targets.json ]]'
NEW=$R/New.Stack
mkdir -p $NEW && jq -n '{name: "New.Stack", repos: [{folder: "api", base: "main"}]}' > $NEW/stack.jsonc && print '{}' > $NEW/externals.jsonc
cp $CF $TMP/config.before
dc check --stack $NEW
t "check --stack takes a stack folder nobody registered, and registers nothing" \
  '[[ $RC == 0 ]] && has "^main: no errors$" && [[ $(tail -n 1 $LOG/dotnet.log | cut -d"|" -f1) == "run --file $H/.stackfork/check/new.stack/check.cs -- "* ]] && cmp -s $CF $TMP/config.before'
dc doctor --only stack --stack $NEW
t "doctor --only stack --stack takes it too, and checks only that stack" '! herr "no stack" && has "^(ok    |FAIL  )check: " && ! has "Sample.Stack" && cmp -s $CF $TMP/config.before'
dh check --stack $T/nowhere
t "check --stack of a folder without stack.jsonc is still no-stack" '[[ $RC == 1 ]] && herr "no stack .$T/nowhere."'
dh ext --stack $NEW
t "other commands still take registered stacks only" '[[ $RC == 1 ]] && herr "no stack .$NEW."'
rm -rf $NEW
dc check 999 --json
t "check of a workspace without a snapshot: not-found" 'err 1 not-found'
touch $CTL/check.fail
dc check
rm $CTL/check.fail
t "a check app that doesn't build is an error naming the build error" \
  '[[ $RC == 1 ]] && has "^error +the stack.s check did not run \(dotnet run --file .*\): check.cs\(1,1\): error CS0246"'
print -r -- '<Project Sdk="Microsoft.NET.Sdk"><ItemGroup><PackageReference Include="Stackfork.Hosting" Version="1.2.0" /></ItemGroup></Project>' > $CSPROJ
dc doctor
t "doctor warns when Stackfork.Hosting's major.minor differs from the CLI's" 'has "^warn  Stackfork.Hosting 1.2.0, stackfork $V: a different major.minor can read stack.jsonc differently"'
dc check
t "a PackageReference makes the check app use that package" '[[ $RC == 0 ]] && grep -qx "#:package Stackfork.Hosting@1.2.0" $H/.stackfork/check/sample/check.cs'
print -r -- '<configuration />' > $S/nuget.config
dc check
rm $S/nuget.config
t "the check app restores through the nuget.config nearest the AppHost (its feeds have the package)" \
  '[[ $RC == 0 ]] && grep -qx "#:property RestoreConfigFile=$S/nuget.config" $H/.stackfork/check/sample/check.cs'
rm $CSPROJ
print -r -- '{ "appHost": { "path": "apphost.mts", "language": "typescript/nodejs" }, "packages": { "Stackfork.Hosting": "../../../../tmp/hosting/Stackfork.Hosting.csproj" } }' > $S/Sample.Stack.AppHost/aspire.config.json
dc check
rm $S/Sample.Stack.AppHost/aspire.config.json; cp $TMP/apphost.csproj $CSPROJ
t "a TypeScript AppHost's aspire.config.json names the library for the check" '[[ $RC == 0 ]] && grep -qx "#:project $HOSTING" $H/.stackfork/check/sample/check.cs'

print "== config"
dhin() { local f=$1; shift; ( cd $C && exec env -i HOME=$H PATH=$TPATH USER=$USER TMPDIR=$TMPDIR LANG=en_US.UTF-8 STACKFORK_TEST_LOG=$LOG STACKFORK_TEST_CTL=$CTL "${X[@]}" $BIN "$@" ) <$f >$LOG/.out 2>$LOG/.err; RC=$?; OUT=$(<$LOG/.out) ERR=$(<$LOG/.err); X=() C=$T }
cp $S/stack.jsonc $TMP/stack.before
dh config get stack.jsonc --json
SJ_HASH=$(jq -r .hash <<< $(data))
t "config get: the file's text, its parsed value and a hash" '[[ $RC == 0 && $(jq -r .text <<< $(data)) == $(<$S/stack.jsonc) && $(jq -r .value.name <<< $(data)) == $(jq -r .name $S/stack.jsonc) && ${#SJ_HASH} == 16 ]]'
print '{' > $S/personal.jsonc
dh config get personal.jsonc --json
t "config get of a file that isn't valid JSONC: the text, value null and the parse error, exit 0" \
  '[[ $RC == 0 ]] && jq -e ".text == \"{\n\" and .value == null and (.parseError | test(\"not valid JSON\"))" <<< $(data) >/dev/null'
rm $S/personal.jsonc
dh config get secrets.jsonc --json
t "config get secrets.jsonc: names only, never a value" \
  '[[ $RC == 0 ]] && jq -e "(.names.ConnectionStrings | length > 0) and (has(\"text\") | not)" <<< $(data) >/dev/null && ! grep -q SECRET <<< $OUT'
jq '.name = "Sample Stack 2"' $TMP/stack.before > $TMP/new-stack.jsonc
dhin $TMP/new-stack.jsonc config write stack.jsonc --expect 0000000000000000 --json
t "config write refuses when the file changed since it was read" 'err 1 changed && cmp -s $S/stack.jsonc $TMP/stack.before'
dhin $TMP/new-stack.jsonc config write stack.jsonc --expect $SJ_HASH --dry-run --json
t "config write --dry-run: the diff and the check, nothing written" \
  '[[ $RC == 0 ]] && jq -e ".written == false and (.diff | test(\"Sample Stack 2\")) and .errors == []" <<< $(data) >/dev/null && cmp -s $S/stack.jsonc $TMP/stack.before'
jq '.nope = 1' $TMP/stack.before > $TMP/bad-stack.jsonc
dhin $TMP/bad-stack.jsonc config write stack.jsonc --expect $SJ_HASH --json
t "config write of text that fails the check: the errors, naming the live file, the live file untouched, no copy left" \
  '[[ $RC == 1 ]] && jq -e --arg f $S/stack.jsonc ".written == false and (.errors[0] | test(\"unknown key .nope.\") and startswith(\$f + \":\")) and all(.errors[]; contains(\"check-\") | not)" <<< $(data) >/dev/null && cmp -s $S/stack.jsonc $TMP/stack.before && [[ -z $(ls -A ${S:h} | grep check-) ]]'
dhin $TMP/new-stack.jsonc config write stack.jsonc --expect $SJ_HASH --json
t "config write: checked in a copy, then the live file replaced and the old text backed up, readable only by the user" \
  '[[ $RC == 0 ]] && jq -e ".written == true" <<< $(data) >/dev/null && cmp -s $S/stack.jsonc $TMP/new-stack.jsonc && cmp -s $H/.stackfork/backups/sample/stack.jsonc.* $TMP/stack.before && [[ $(ls -l $H/.stackfork/backups/sample/stack.jsonc.* | cut -c1-10) == -rw------- ]]'
cp $TMP/stack.before $S/stack.jsonc
dhin $TMP/new-stack.jsonc config write secrets.jsonc --expect none --json
t "config write doesn't take secrets.jsonc (config secret does)" 'err 2 usage'
cp $LS $TMP/secrets.before
print -n 'NEWVALUE77' > $TMP/secret.txt
dhin $TMP/secret.txt config secret new-token --json
t "config secret sets Secrets.<name> and never prints it" \
  '[[ $RC == 0 ]] && ! grep -q NEWVALUE77 <<< "$OUT$ERR" && grep -q "\"new-token\": \"NEWVALUE77\"" $LS'
dh config secret new-token --remove --json
t "config secret --remove drops it" '[[ $RC == 0 ]] && ! grep -q new-token $LS'
cp $TMP/secrets.before $LS
rm -rf $H/.stackfork/backups

{ print -r -- '{'; print -r -- '  // kept by config edit'; tail -n +2 $TMP/stack.before } > $TMP/stack.commented
cp $TMP/stack.commented $S/stack.jsonc
dh config get stack.jsonc --json
SJ_HASH=$(jq -r .hash <<< $(data))
print -r -- '[{"path":["name"],"value":"Sample Stack 2"}]' > $TMP/edit-name.json
DA='-  "name": "Sample.Stack",' DB='+  "name": "Sample Stack 2",'
dhin $TMP/edit-name.json config edit stack.jsonc --expect $SJ_HASH --dry-run --json
t "config edit --dry-run: the diff and the check, nothing written" \
  '[[ $RC == 0 ]] && jq -e --arg a $DA --arg b $DB ".written == false and .edits == 1 and .errors == [] and (.diff | contains(\$a) and contains(\$b))" <<< $(data) >/dev/null && cmp -s $S/stack.jsonc $TMP/stack.commented'
dhin $TMP/edit-name.json config edit stack.jsonc --expect 0000000000000000 --json
t "config edit refuses when the file changed since it was read" 'err 1 changed && cmp -s $S/stack.jsonc $TMP/stack.commented'
print -r -- '[{"path":["nope"],"value":1}]' > $TMP/edit-nope.json
dhin $TMP/edit-nope.json config edit stack.jsonc --expect $SJ_HASH --json
t "config edit that fails the check: the errors, the file untouched, no copy left" \
  '[[ $RC == 1 ]] && jq -e ".written == false and (.errors[0] | test(\"unknown key .nope.\"))" <<< $(data) >/dev/null && cmp -s $S/stack.jsonc $TMP/stack.commented && [[ -z $(ls -A ${S:h} | grep check-) ]]'
print -r -- '[{"path":["repos",9],"value":{"folder":"x","base":"main"}}]' > $TMP/edit-far.json
dhin $TMP/edit-far.json config edit stack.jsonc --expect $SJ_HASH --json
t "config edit whose result doesn't parse to the edits (an index past the end): bad-edit, nothing written" 'err 1 bad-edit && cmp -s $S/stack.jsonc $TMP/stack.commented'
dhin $TMP/edit-name.json config edit stack.jsonc --expect $SJ_HASH --json
W=$(data)
dh config get stack.jsonc --json
t "config edit: written with its comments, the old text backed up readable only by the user, the hash the new one" \
  '[[ $(jq -r .written <<< $W) == true && $(jq -r .value.name <<< $(data)) == "Sample Stack 2" && $(grep -c // $S/stack.jsonc) == 1 && $(jq -r .hash <<< $W) == $(jq -r .hash <<< $(data)) ]] && grep -q "// kept by config edit" $S/stack.jsonc && cmp -s $H/.stackfork/backups/sample/stack.jsonc.* $TMP/stack.commented && [[ $(ls -l $H/.stackfork/backups/sample/stack.jsonc.* | cut -c1-10) == -rw------- ]]'
SJ_HASH=$(jq -r .hash <<< $(data))
print -r -- '[{"path":["snapshot"],"remove":true},{"path":["repos",2,"copy",1],"remove":true},{"path":["repos",2,"setup",1],"value":"echo hi"},{"path":["repos",0,"copy",1],"value":"notes.md"}]' > $TMP/edit-many.json
dhin $TMP/edit-many.json config edit stack.jsonc --expect $SJ_HASH --json
RCE=$RC
dh config get stack.jsonc --json
t "config edit: removes a key and an array's last item, appends to arrays, each as asked" \
  '[[ $RCE == 0 ]] && jq -e "(.value | has(\"snapshot\") | not) and .value.repos[2].copy == [\"CLAUDE.local.md\"] and .value.repos[2].setup == [\"yarn install --frozen-lockfile\", \"echo hi\"] and .value.repos[0].copy == [\"docs/CLAUDE.local.md\", \"notes.md\"] and .value.name == \"Sample Stack 2\"" <<< $(data) >/dev/null && [[ $(grep -c // $S/stack.jsonc) == 1 ]]'
cp $S/stack.jsonc $TMP/stack.edited
for bad in x '{}' '[]' '[{"path":[],"value":1}]' '[{"path":["a"],"value":1,"remove":true}]' '[{"path":["a"]}]' '[{"path":["a",-1],"value":1}]' '[{"path":["a"],"remove":false}]'; do
  print -rn -- $bad > $TMP/edit-bad.json
  dhin $TMP/edit-bad.json config edit stack.jsonc --expect $SJ_HASH --json
  t "config edit refuses stdin that is not a list of edits: $bad" 'err 2 usage && cmp -s $S/stack.jsonc $TMP/stack.edited'
done
dhin $TMP/edit-name.json config edit secrets.jsonc --expect none --json
t "config edit doesn't take secrets.jsonc" 'err 2 usage'
cp $TMP/stack.before $S/stack.jsonc
cp $LS $TMP/secrets.before
print -n 'NEWCS77' > $TMP/secret.txt
dhin $TMP/secret.txt config secret new-cs --cs --json
W=$(data) WO="$OUT$ERR"
dh config get secrets.jsonc --json
t "config secret --cs sets ConnectionStrings.<name> and never prints it" \
  '[[ $(jq -r .section <<< $W) == ConnectionStrings ]] && ! grep -q NEWCS77 <<< $WO && jq -e ".names.ConnectionStrings | index(\"new-cs\")" <<< $(data) >/dev/null && grep -q "\"new-cs\": \"NEWCS77\"" $LS'
dh config secret new-cs --cs --remove --json
t "config secret --cs --remove drops it" '[[ $RC == 0 ]] && ! grep -q new-cs $LS'
dhin $TMP/secret.txt config secret a:b --json
t "config secret refuses a name with ':' (it would nest the key)" 'err 2 usage && ! grep -q NEWCS77 $LS'
cp $TMP/secrets.before $LS
rm -rf $H/.stackfork/backups

print "== targets"
for f in services.jsonc personal.jsonc; do rm -f $TMP/$f.targets; [[ -f $S/$f ]] && cp $S/$f $TMP/$f.targets; done
rm -f $TMP/ps.targets; [[ -f $CTL/ps.json ]] && cp $CTL/ps.json $TMP/ps.targets
cat > $S/services.jsonc <<'JSON'
{
  "services": {
    "api": {
      "project": "api/api.csproj", "ports": { "http": 5101 },
      "uses": {
        "quotes": { "default": "local" },
        "settings": { "from": "settings-api", "default": "dev" },
        "log-level": { "default": "quiet", "envByTarget": { "quiet": {}, "verbose": {} } }
      }
    },
    "web": { "project": "web/web.csproj", "ports": { "http": 5100 }, "uses": { "api": { "default": "local", "env": { "API": "{url}" } } } }
  }
}
JSON
WT=$R/.workspaces/630 TF=$R/.workspaces/630/targets.json MF=$H/.stackfork/targets/sample.json
dh new 630
print '[]' > $CTL/ps.json
: > $LOG/aspire.log
dh targets 630 --json
t "targets <id> on a never-started workspace: each dependency, its targets sorted as the dashboard's switch lists them, its default; no file, no aspire call" \
  '[[ $RC == 0 && ! -e $TF && ! -s $LOG/aspire.log ]] && jq -e --arg f $TF ".id == \"630\" and .stack == \"sample\" and .file == \$f and .running == null and (has(\"changed\") | not) and .uses == [
    {service: \"api\", dep: \"quotes\", from: \"quotes\", kind: \"external\", targets: [\"dev\", \"local\"], default: \"local\", chosen: null},
    {service: \"api\", dep: \"settings\", from: \"settings-api\", kind: \"external\", targets: [\"dev\", \"stage\"], default: \"dev\", chosen: null},
    {service: \"api\", dep: \"log-level\", from: \"log-level\", kind: \"own\", targets: [\"quiet\", \"verbose\"], default: \"quiet\", chosen: null},
    {service: \"web\", dep: \"api\", from: \"api\", kind: \"service\", targets: [\"local\"], default: \"local\", chosen: null}]" <<< $(data) >/dev/null'
dh targets 630 api.quotes=dev --json
t "targets <id> svc.dep=target saves it in the workspace's targets.json; stopped: nothing switches" \
  '[[ $RC == 0 && $(jq -c . $TF) == "{\"api\":{\"quotes\":\"dev\"}}" ]] && ! grep -q "^resource" $LOG/aspire.log && jq -e ".running == false and .changed == [{service: \"api\", dep: \"quotes\", was: \"local\", now: \"dev\", default: \"local\", switched: false}] and (.uses[0].chosen == \"dev\")" <<< $(data) >/dev/null && ev ".type == \"progress\" and .step == \"targets\" and .status == \"done\" and (.changed | length == 1)"'
dh targets 630 API.Log-Level=VERBOSE
t "targets takes any case and stores the catalog's spelling" \
  '[[ $RC == 0 && $(jq -c . $TF) == "{\"api\":{\"quotes\":\"dev\",\"log-level\":\"verbose\"}}" ]] && has "^api\.log-level: quiet -> verbose \(applies on the next sfk up\)$"'
dh targets 630
t "targets <id> prints each dependency, what it starts on and the default when chosen" \
  '[[ $RC == 0 ]] && has "^api\.quotes +dev \(default local\)  \[dev, local\]$" && has "^api\.settings +dev  \[dev, stage\]$" && has "^web\.api +local  \[local\]$"'
cp $TF $TMP/tf.before
dh targets 630 api.quotes=stage --json
t "a target the dependency doesn't have: usage, naming its targets; nothing written" \
  'err 2 usage && [[ $(tail -n 1 <<< $OUT | jq -r .message) == "api.quotes: \"stage\" is not a target (dev, local)" ]] && cmp -s $TF $TMP/tf.before'
dh targets 630 nope.quotes=dev --json
t "an unknown service: not-found" 'err 1 not-found && cmp -s $TF $TMP/tf.before'
dh targets 630 api.quotes=local api.nope=dev --json
t "an unknown dependency: not-found, and the valid assignment before it isn't saved either" 'err 1 not-found && cmp -s $TF $TMP/tf.before'
dh targets 630 api=dev --json
t "an assignment without <service>.<dependency>: usage" 'err 2 usage'
dh targets 630 api.quotes=local api.log-level= --json
t "back to the default (by name, or empty) removes the entry" \
  '[[ $RC == 0 && $(jq -c . $TF) == "{}" ]] && jq -e "[.changed[] | [.dep, .was, .now]] == [[\"quotes\", \"dev\", \"local\"], [\"log-level\", \"verbose\", \"quiet\"]]" <<< $(data) >/dev/null'
print -r -- '{ "Services": { "API": { "uses": { "Settings": { "default": "stage" } } } } }' > $S/personal.jsonc
dh targets 630 api.settings=dev --json
t "a personal.jsonc default (keys in any case) is the default; a choice of the services.jsonc default is kept" \
  '[[ $RC == 0 && $(jq -c . $TF) == "{\"api\":{\"settings\":\"dev\"}}" ]] && jq -e ".uses[1] | .default == \"stage\" and .chosen == \"dev\"" <<< $(data) >/dev/null'
rm $S/personal.jsonc; [[ -f $TMP/personal.jsonc.targets ]] && cp $TMP/personal.jsonc.targets $S/personal.jsonc
dh targets main api.quotes=dev --json
t "targets main keeps main's choices in the hub, by registry name" \
  '[[ $RC == 0 && $(jq -c . $MF) == "{\"api\":{\"quotes\":\"dev\"}}" ]] && jq -e --arg f $MF ".id == \"main\" and .file == \$f" <<< $(data) >/dev/null'
X=(STACKFORK_WS=630) dh targets --json
t "targets without <id> resolves the workspace as up does" '[[ $RC == 0 ]] && jq -e ".id == \"630\" and .uses[1].chosen == \"dev\"" <<< $(data) >/dev/null'
rm -f $MF
jq --arg a $H/.stackfork/run/102/Sample.Stack.AppHost/Sample.Stack.AppHost.csproj -n '[{appHostPath: $a, status: "Running", dashboardUrl: "https://localhost:17500/login?t=x", appHostPid: 50010}]' > $CTL/ps.json
: > $LOG/aspire.log
dh targets 102 api.quotes=dev --json
t "a running stack also switches the resource" \
  '[[ $RC == 0 && $(jq -c . $WS1/targets.json) == "{\"api\":{\"quotes\":\"dev\"}}" ]] && grep -qx "resource api switch-quotes --value dev --apphost $H/.stackfork/run/102/Sample.Stack.AppHost --non-interactive --nologo" $LOG/aspire.log && jq -e ".running == true and .changed[0].switched == true" <<< $(data) >/dev/null'
: > $LOG/aspire.log
dh targets 102 api.quotes=dev --json
t "the same target again changes nothing and switches nothing" '[[ $RC == 0 ]] && ! grep -q "^resource" $LOG/aspire.log && jq -e ".changed == []" <<< $(data) >/dev/null'
touch $CTL/resource.fail
dh targets 102 api.quotes= --json
rm $CTL/resource.fail
t "a switch that fails: saved anyway, warning switch-failed, exit 1" \
  '[[ $RC == 1 && $(jq -c . $WS1/targets.json) == "{}" ]] && ev ".type == \"warning\" and .code == \"switch-failed\" and (.message | test(\"saved; applies on the next sfk up\"))" && jq -e ".changed[0].switched == false" <<< $(data) >/dev/null'
cp $S/services.jsonc $TMP/services.jsonc.nodefault
jq 'del(.services.api.uses.quotes.default)' $TMP/services.jsonc.nodefault > $S/services.jsonc
dh targets 102 api.quotes=dev
: > $LOG/aspire.log
dh targets 102 api.quotes=
cp $TMP/services.jsonc.nodefault $S/services.jsonc
t "clearing a dependency with no default on a running stack: nothing switches, it applies on the next up" \
  '[[ $RC == 0 ]] && ! grep -q "^resource" $LOG/aspire.log && has "^api\.quotes: dev -> null \(applies on the next sfk up\)$"'
# ls <id>: each switch's default, chosen target, whether it is switched and whether its target is unavailable.
SN=$H/.stackfork/run/102
for f in services.jsonc externals.jsonc; do rm -f $TMP/$f.snap; [[ -f $SN/$f ]] && cp $SN/$f $TMP/$f.snap; done
cp $CTL/describe.json $TMP/describe.labels
cp $S/externals.jsonc $SN/externals.jsonc
cat > $SN/services.jsonc <<'JSON'
{
  "services": {
    "api": { "project": "api/api.csproj", "uses": { "quotes": { "default": "dev" }, "settings": { "from": "settings-api", "default": "dev" } } },
    "web": { "project": "web/web.csproj", "uses": { "quotes": { "default": "local" }, "log-level": { "default": "quiet", "envByTarget": { "quiet": {}, "verbose": {} } } } }
  }
}
JSON
print -r -- '{ "Services": { "API": { "uses": { "Settings": { "default": "stage" } } } } }' > $S/personal.jsonc
print -r -- '{"web":{"QUOTES":"DEV"}}' > $WS1/targets.json
jq -n '{resources: [
  {name: "api-x", displayName: "api", state: "Running", urls: [], properties: {"target.quotes": "local", "target.settings": "stage (unavailable)", "target.other": "x"},
   commands: {"switch-quotes": {state: "Enabled", argumentInputs: [{name: "value", options: {dev: "dev", local: "local"}}]},
     "switch-settings": {state: "Enabled", argumentInputs: [{name: "value", options: {dev: "dev"}}]}}},
  {name: "web-x", displayName: "web", state: "NotStarted", urls: [], properties: {},
   commands: {"switch-quotes": {displayName: "Switch quotes target (local)", state: "Enabled", argumentInputs: [{name: "value", options: {dev: "dev", local: "local"}}]},
     "switch-log-level": {state: "Enabled", argumentInputs: [{name: "value", options: {quiet: "quiet", verbose: "verbose"}}]}}}]}' > $CTL/describe.json
dh ls 102 --fresh --json
t "ls <id> switches: current from the AppHost once shown, else the chosen target, else the default; the default from the running snapshot and personal.jsonc" \
  '[[ $RC == 0 ]] && jq -e ".resources | map({name, switches, targets}) == [
    {name: \"api\", targets: {quotes: \"local\", settings: \"stage (unavailable)\", other: \"x\"}, switches: {
      quotes: {current: \"local\", options: [\"dev\", \"local\"], from: \"quotes\", default: \"dev\", chosen: null, switched: true, unavailable: false},
      settings: {current: \"stage\", options: [\"dev\"], from: \"settings-api\", default: \"stage\", chosen: null, switched: false, unavailable: true}}},
    {name: \"web\", targets: {}, switches: {
      quotes: {current: \"dev\", options: [\"dev\", \"local\"], from: \"quotes\", default: \"local\", chosen: \"dev\", switched: true, unavailable: false},
      \"log-level\": {current: \"quiet\", options: [\"quiet\", \"verbose\"], from: \"log-level\", default: \"quiet\", chosen: null, switched: false, unavailable: false}}}]" <<< $(data) >/dev/null'
cp $CTL/describe.json $TMP/describe.switches
jq -n '{resources: [
  {name: "quotes-x", displayName: "quotes", state: "Running", healthStatus: "Unhealthy", startTimestamp: "2026-12-10T09:55:08.359+00:00", urls: [], properties: {},
   healthReports: {"quotes_http_/health_200_check": {status: "Unhealthy", description: "/health timed out after 10 s"}, quotes_db: {status: "Degraded", exceptionMessage: "no db"},
     quotes_ok: {status: "Healthy", description: "fine"}, quotes_pending: {}}},
  {name: "settings-api-x", displayName: "settings-api", state: "Finished", urls: [], properties: {}, healthReports: {x_check: {status: "Unhealthy"}}},
  {name: "web-x", displayName: "web", state: "NotStarted", urls: [], properties: {}, healthReports: {}}]}' > $CTL/describe.json
dh ls 102 --fresh --json
cp $TMP/describe.switches $CTL/describe.json
t "ls <id>: usedBy from the running snapshot's uses, the reason of each failing health check, and the start time" \
  '[[ $RC == 0 ]] && jq -e ".resources | map({name, usedBy, healthReason, startedAt}) == [
    {name: \"quotes\", usedBy: [{service: \"api\", dep: \"quotes\"}, {service: \"web\", dep: \"quotes\"}], healthReason: \"/health timed out after 10 s; no db\", startedAt: \"2026-12-10T09:55:08.359+00:00\"},
    {name: \"settings-api\", usedBy: [{service: \"api\", dep: \"settings\"}], healthReason: \"x_check\", startedAt: null},
    {name: \"web\", usedBy: [], healthReason: null, startedAt: null}]" <<< $(data) >/dev/null'
print -r -- '{"web": ' > $WS1/targets.json
cp $WS1/targets.json $TMP/tf.bad
dh ls 102 --fresh --json
t "a bad targets.json: ls <id> still reads, on the defaults, with one bad-stack warning" \
  '[[ $RC == 0 ]] && [[ $(jq -s "[.[] | select(.type == \"warning\" and .code == \"bad-stack\")] | length" <<< $OUT) == 1 ]] && jq -e ".resources[1].switches.quotes.chosen == null" <<< $(data) >/dev/null'
dh targets 102 api.quotes=dev --json
t "a bad targets.json: targets refuses with bad-stack and leaves the file alone" 'err 1 bad-stack && cmp -s $WS1/targets.json $TMP/tf.bad'
cp $TMP/describe.labels $CTL/describe.json
rm -f $WS1/targets.json $S/personal.jsonc $SN/services.jsonc $SN/externals.jsonc
[[ -f $TMP/personal.jsonc.targets ]] && cp $TMP/personal.jsonc.targets $S/personal.jsonc
for f in services.jsonc externals.jsonc; do [[ -f $TMP/$f.snap ]] && cp $TMP/$f.snap $SN/$f; done
jq '.modules.targets = false' $H/.stackfork/config.json > $TMP/cf.json && cp $TMP/cf.json $H/.stackfork/config.json
dh targets 630 --json
jq 'del(.modules.targets) | if .modules == {} then del(.modules) else . end' $H/.stackfork/config.json > $TMP/cf.json && cp $TMP/cf.json $H/.stackfork/config.json
t "with Targets off, targets fails with module-off" 'err 1 module-off'
dh --help
t "--help lists targets" 'has "^  stackfork targets \[<id[|]main>\]"'
print -r -- '{"api":{"quotes":"dev"}}' > $TF
dh rm 630
t "rm deletes the workspace's targets.json with the folder" '[[ $RC == 0 && ! -e $WT ]]'
rm -f $WS1/targets.json
rm $CTL/ps.json; [[ -f $TMP/ps.targets ]] && cp $TMP/ps.targets $CTL/ps.json
rm $S/services.jsonc; [[ -f $TMP/services.jsonc.targets ]] && cp $TMP/services.jsonc.targets $S/services.jsonc

print "== ls --git"
WG=$R/.workspaces/620
dh new 620
t "ls --git: a workspace to check" '[[ $RC == 0 && -d $WG/repos/api ]]'
dh ls --json
t "ls without --git: no repos key" '[[ $RC == 0 ]] && jq -e "all(.[]; has(\"repos\") | not)" <<< $(data) >/dev/null'
cp $H/.stackfork/registry.json $TMP/registry.json
jq '.workspaces["104"] = {stack: "sample", root: "/nowhere/104", portStart: 23400} | .workspaces["621"] = {stack: "gone", root: "/nowhere/621", portStart: 23500}' $TMP/registry.json > $TMP/registry.new && mv $TMP/registry.new $H/.stackfork/registry.json
: > $LOG/git.log
dh ls --git --fresh --json
GIT=$(data)
cp $TMP/registry.json $H/.stackfork/registry.json
API_SHA=$(git -C $WG/repos/api rev-parse --short HEAD)
t "ls --git: every repo has the full key set, in order" \
  'jq -e "[.[] | .repos // [] | .[] | keys_unsorted] | length > 0 and all(. == [\"folder\",\"base\",\"path\",\"branch\",\"ahead\",\"behind\",\"changed\",\"unpushed\",\"lastCommit\",\"fetchedAt\"])" <<< $GIT >/dev/null'
t "ls --git: null for orphan and unknown rows, [] without workspace.json" \
  'jq -e "(map(select(.state == \"orphan\" or .state == \"unknown\")) | length >= 2 and all(.repos == null)) and (.[] | select(.id == \"104\") | .repos == [])" <<< $GIT >/dev/null'
t "ls --git: a clean detached worktree" \
  'jq -e --arg p $WG/repos/api --arg sha $API_SHA ".[] | select(.id == \"620\") | .repos[0] | .folder == \"api\" and .base == \"development\" and .path == \$p and .branch == null and .ahead == 0 and .behind == 0 and .changed == 0 and .unpushed == 0 and .lastCommit.sha == \$sha and .lastCommit.subject == \"upstream development\" and (.lastCommit.at | test(\"^20\")) and (.fetchedAt | test(\"^20.*Z$\"))" <<< $GIT >/dev/null'
t "ls --git: main's checkouts with their branch" 'jq -e ".[0] | .id == \"main\" and ([.repos[].folder] == [\"api\",\"quotes\",\"web\"]) and .repos[0].branch == \"feature/main-work\"" <<< $GIT >/dev/null'
t "ls --git: every git status runs with --no-optional-locks" '[[ -s $LOG/git.log ]] && ! grep -v -- "--no-optional-locks" $LOG/git.log | grep -q .'
print change >> $WG/repos/quotes/README.md; print new > $WG/repos/quotes/new.txt
( cd $WG/repos/api && git switch -qc feature/620 && print work >> src/a.cs && git commit -qam "work 620" )
FETCHED=$(jq -r '.[] | select(.id == "620") | .repos[2].fetchedAt' <<< $GIT)
advance web dev; git -C $R/web fetch -q origin
dh ls --git --fresh --json
G=$(jq -c '.[] | select(.id == "620") | .repos' <<< $(data))
t "ls --git: 2 changed" 'jq -e ".[1] | .changed == 2 and .unpushed == 0 and .ahead == 0" <<< $G >/dev/null'
t "ls --git: a new commit is 1 ahead and 1 unpushed, on its branch" 'jq -e ".[0] | .branch == \"feature/620\" and .ahead == 1 and .unpushed == 1 and .lastCommit.subject == \"work 620\"" <<< $G >/dev/null'
t "ls --git: behind 1 after a fetch, and fetchedAt moves" 'jq -e --arg f $FETCHED ".[2] | .behind == 1 and .ahead == 0 and .fetchedAt != \$f" <<< $G >/dev/null'
dh ls --git --fresh
t "ls --git (text): a line per repo" \
  '[[ $RC == 0 ]] && has "^  repo +api +feature/620 +1 unpushed · 1 ahead$" && has "^  repo +quotes +detached +2 changed$" && has "^  repo +web +detached +1 behind$" && has "^  repo +quotes +main +1 behind$"'
dh ls 620 --diff api --json
t "ls <id> --diff: a repo's commits against origin/<base> as files and a patch" \
  '[[ $RC == 0 ]] && jq -e --arg p $WG/repos/api ".id == \"620\" and .folder == \"api\" and .base == \"development\" and .path == \$p and (.mergeBase | test(\"^[0-9a-f]{40}$\")) and .files == [{path: \"src/a.cs\", status: \"M\", added: 1, removed: 0}] and (.patch | test(\"\\\\+work\")) and .truncated == false" <<< $(data) >/dev/null'
dh ls 620 --diff quotes --json
t "ls <id> --diff: uncommitted edits and untracked files too" \
  '[[ $RC == 0 ]] && jq -e ".files == [{path: \"README.md\", status: \"M\", added: 1, removed: 0}, {path: \"new.txt\", status: \"?\", added: null, removed: null}]" <<< $(data) >/dev/null'
dh ls 620 --diff quotes
t "ls <id> --diff (text): a line per file" '[[ $RC == 0 ]] && has "^M  \+1 -0 +README.md$" && has "^\?  \+- -- +new.txt$"'
WQ=$WG/repos/quotes QA=$'q"t\tab.txt' QB='u"n.txt'
print a > $WQ/$QA && print b > $WQ/$QB && git -C $WQ add $QA
dh ls 620 --diff quotes --json
t "ls <id> --diff: a name with a quote or a tab comes through as it is, with its status" \
  '[[ $RC == 0 ]] && jq -e --arg a "$QA" --arg b "$QB" "[.files[] | select(.path == \$a or .path == \$b) | [.path, .status]] == [[\$a, \"A\"], [\$b, \"?\"]]" <<< $(data) >/dev/null'
git -C $WQ rm -q --cached $QA && rm $WQ/$QA $WQ/$QB
B1=$(print x | git -C $WQ hash-object -w --stdin) B2=$(print y | git -C $WQ hash-object -w --stdin)
printf '0 %s\tREADME.md\n100644 %s 1\tREADME.md\n100644 %s 2\tREADME.md\n100644 %s 3\tREADME.md\n' $(printf '0%.0s' {1..40}) $B1 $B2 $B1 | git -C $WQ update-index --index-info
dh ls 620 --diff quotes --json
t "ls <id> --diff: a file in a merge conflict shows as M" '[[ $RC == 0 ]] && jq -e ".files[0] == {path: \"README.md\", status: \"M\", added: 1, removed: 0}" <<< $(data) >/dev/null'
printf '0 %s\tREADME.md\n100644 %s 0\tREADME.md\n' $(printf '0%.0s' {1..40}) $(git -C $WQ rev-parse HEAD:README.md) | git -C $WQ update-index --index-info
head -c 300000 /dev/zero | tr '\0' x | fold -w 100 > $WQ/big.txt && git -C $WQ add big.txt
dh ls 620 --diff quotes --json
t "ls <id> --diff: a patch past 200,000 characters is cut, truncated true" '[[ $RC == 0 ]] && jq -e "(.patch | length) == 200000 and .truncated == true" <<< $(data) >/dev/null'
git -C $WQ rm -q --cached big.txt && rm $WQ/big.txt
dh ls 620 --diff quotes --json
t "ls <id> --diff: the repo is back as it was" '[[ $RC == 0 ]] && jq -e "[.files[].path] == [\"README.md\", \"new.txt\"]" <<< $(data) >/dev/null'
dh ls 620 --diff web
t "ls <id> --diff: only behind is no changes" '[[ $RC == 0 ]] && has "^web: no changes against origin/"'
dh ls 620 --diff nope
t "ls <id> --diff of an unknown repo: not-found" '[[ $RC == 1 ]] && herr "no repo .nope. in 620"'
dh ls --diff api
t "ls --diff needs one <id>" '[[ $RC == 2 ]] && herr "usage: stackfork ls <id\|main> --diff"'
git -C $WG/repos/api push -q origin feature/620 2>/dev/null
QS=$(git -C $R/quotes rev-parse refs/remotes/origin/main)
git -C $R/quotes update-ref -d refs/remotes/origin/main
mv $WG/repos/web $TMP/web620
dh ls --git --fresh --json
G=$(jq -c '.[] | select(.id == "620") | .repos' <<< $(data))
mv $TMP/web620 $WG/repos/web
git -C $R/quotes update-ref refs/remotes/origin/main $QS
t "ls --git: pushed without -u is 0 unpushed, still 1 ahead" 'jq -e ".[0] | .unpushed == 0 and .ahead == 1" <<< $G >/dev/null'
t "ls --git: no origin/<base> gives null ahead and behind" 'jq -e ".[1] | .ahead == null and .behind == null and .changed == 2" <<< $G >/dev/null'
t "ls --git: a missing repo folder says so, the others still report" 'jq -e ".[2].error == \"missing\" and .[0].error == null and .[0].branch == \"feature/620\"" <<< $G >/dev/null'
git -C $WG/repos/quotes fetch -q origin
touch -t 202001010000 $R/quotes/.git/FETCH_HEAD
dh ls --git --fresh --json
t "ls --git: fetchedAt is the newest fetch in any checkout of the repo, a workspace's too" \
  '[[ -f $(git -C $WG/repos/quotes rev-parse --absolute-git-dir)/FETCH_HEAD ]] && jq -e "[.[] | select(.id == \"620\" or .id == \"main\") | .repos[] | select(.folder == \"quotes\") | .fetchedAt] | length == 2 and all(test(\"^2020\") | not)" <<< $(data) >/dev/null'
touch $CTL/remotes.fail
dh ls --git --fresh --json; G=$(jq -c '.[] | select(.id == "620") | .repos' <<< $(data))
dh rm 620 --json; RMG=$OUT; RCG=$RC
rm $CTL/remotes.fail
t "ls --git: unpushed is null when git can't count it" 'jq -e ".[0] | .unpushed == null and .branch == \"feature/620\"" <<< $G >/dev/null'
t "rm refuses when it can't count unpushed commits: git-failed, nothing removed" \
  '[[ $RCG == 1 && -d $WG/repos/api ]] && tail -n 1 <<< $RMG | jq -e ".type == \"error\" and .code == \"git-failed\"" >/dev/null'
touch $CTL/remotes.fail
dh rm 620 --force --dry-run --json
rm $CTL/remotes.fail
t "rm --force --dry-run when it can't count unpushed commits: a git-failed problem, not a failure" \
  '[[ $RC == 0 && -d $WG/repos/api ]] && jq -e ".blocked == false and any(.problems[]; .kind == \"git-failed\" and .folder == \"api\" and (.text | test(\"^api: could not count\")))" <<< $(data) >/dev/null'
dh ls 620 --git
t "ls <id> takes no --git" '[[ $RC == 2 ]]'
dh ls --follow --git
t "ls --follow takes no --git" '[[ $RC == 2 ]]'
: > $LOG/git.log
follow_bg follow-git; FPID=$!
for i in {1..100}; do jq -e '.rows | length > 0' $LIVE >/dev/null 2>&1 && break; sleep 0.1; done
t "live.json rows have no repos, and the watcher runs no git status" 'jq -e ".rows | length > 0 and all(has(\"repos\") | not)" $LIVE >/dev/null && [[ ! -s $LOG/git.log ]]'
dh ls --git --json; CJ=$(data); dh ls --git --fresh --json
t "ls --git --json from live.json equals the computed one" '[[ $RC == 0 && $CJ == $(data) ]] && jq -e "any(.[]; .id == \"620\" and (.repos | length) == 3)" <<< $CJ >/dev/null'
kill $FPID; wait $FPID 2>/dev/null
for i in {1..30}; do [[ -e $H/.stackfork/live.lock ]] || break; sleep 0.1; done
rm -f $LIVE
dh rm 620 --force
git -C $R/api branch -qD feature/620; git -C $R/api push -q origin --delete feature/620 2>/dev/null
t "ls --git: the workspace is gone again" '[[ $RC == 0 && ! -e $WG ]]'

print "== dry run"
for f in services.jsonc personal.jsonc; do rm -f $TMP/$f.dry; [[ -f $S/$f ]] && cp $S/$f $TMP/$f.dry; done
rm -f $TMP/ps.dry; [[ -f $CTL/ps.json ]] && cp $CTL/ps.json $TMP/ps.dry
print '[]' > $CTL/ps.json
cat > $S/services.jsonc <<'JSON'
{
  "services": {
    "api": { "project": "api/api.csproj", "ports": { "http": 5101 }, "uses": { "quotes": { "default": "local" } } },
    "web": { "project": "web/web.csproj", "ports": { "http": 5100 }, "workspacePorts": { "http": 0 }, "home": "/new", "autoStart": true,
      "uses": { "quotes": { "default": "dev" } } }
  }
}
JSON
WD=$R/.workspaces/640 SD=$H/.stackfork/run/640
dh new 640
P640=$(jq -r '.workspaces["640"].portStart' $H/.stackfork/registry.json)
one() { (( $(wc -l <<< $OUT) == 1 )) && tail -n 1 <<< $OUT | jq -e '.type == "result" and .data.dryRun == true and (.data.plan | test("^[0-9a-f]{16}$"))' >/dev/null }
steps() { jq -c '[.effects[].step]' <<< $(data) }
: > $LOG/aspire.log; : > $LOG/hooks.log; : > $LOG/targets-env.log
dh up 640 --dry-run --json
UP1=$(data)
t "up --dry-run before the first start: one result line, the steps, nothing written or started" \
  '[[ $RC == 0 && ! -e $SD && ! -s $LOG/hooks.log && ! -s $LOG/targets-env.log ]] && one && [[ $(steps) == "[\"mirror\",\"ports\",\"aspire-start\",\"hooks\"]" ]] && ! grep -q "^start" $LOG/aspire.log'
t "up --dry-run: the snapshot, the port window, the start command and the services" \
  'jq -e --arg sd $SD --argjson p $P640 --arg c "aspire start --isolated --apphost $SD/Sample.Stack.AppHost --non-interactive --nologo" ".command == \"up\" and .id == \"640\" and .blocked == false and .problems == [] and .notes == []
    and .effects[0].snapshot == \$sd and .effects[0].first == true
    and .effects[1].portStart == \$p and .effects[1].portEnd == \$p + 99 and .effects[1].apps == [{service: \"web\", url: \"http://localhost:\(\$p)/new\"}]
    and .effects[2].cmd == \$c and .effects[2].services == 2 and .effects[2].autoStart == [\"web\"]" <<< $UP1 >/dev/null'
t "up --dry-run: a hook lists the services whose dependency starts on its target, none of them autoStart, its command a template" \
  'jq -e ".effects[3].hooks == [{when: \"quotes=local\", up: \"hookstub up\", services: [\"api\"], atStart: []}] and (.effects[3].text | test(\"when api starts\"))" <<< $UP1 >/dev/null'
dh up 640 --dry-run --json
t "the same plan twice" '[[ $(jq -r .plan <<< $(data)) == $(jq -r .plan <<< $UP1) ]]'
print -r -- '{"web":{"quotes":"local"}}' > $WD/targets.json
dh up 640 --dry-run --json
t "a targets.json choice moves a service onto the hook, an autoStart one runs it at start, and changes the plan" \
  'jq -e ".effects[3].hooks[0] | .services == [\"api\", \"web\"] and .atStart == [\"web\"]" <<< $(data) >/dev/null && [[ $(jq -r .plan <<< $(data)) != $(jq -r .plan <<< $UP1) ]]'
print -r -- '{ "Services": { "API": { "uses": { "Quotes": { "default": "dev" } } } } }' > $S/personal.jsonc
dh up 640 --dry-run --json
t "a personal.jsonc default moves a service off the hook" 'jq -e ".effects[3].hooks[0].services == [\"web\"]" <<< $(data) >/dev/null'
rm -f $S/personal.jsonc $WD/targets.json; [[ -f $TMP/personal.jsonc.dry ]] && cp $TMP/personal.jsonc.dry $S/personal.jsonc
cp $WD/.claude/settings.local.json $TMP/settings.dry
jq '.hooks[][].hooks[] |= (.command = "/gone/bin/node" | .args[0] = "/gone/stackfork/dist/cli.js")' $TMP/settings.dry > $WD/.claude/settings.local.json
cp $WD/.claude/settings.local.json $TMP/settings.moved
dh up 640 --dry-run --json
t "up --dry-run with moved hooks: a claude-settings step first, settings.local.json unchanged" \
  '[[ $RC == 0 && $(steps) == "[\"claude-settings\",\"mirror\",\"ports\",\"aspire-start\",\"hooks\"]" ]] && cmp -s $WD/.claude/settings.local.json $TMP/settings.moved'
cp $TMP/settings.dry $WD/.claude/settings.local.json
dh up 640 --dry-run
t "up --dry-run (text): a line per step and the plan" '[[ $RC == 0 ]] && has "^  mirror +copies the stack to the snapshot $SD$" && has "^plan [0-9a-f]{16}$" && [[ ! -e $SD ]]'
dh up 640 --expect 0000000000000000 --json
t "up --expect of another plan: changed, exit 1, nothing started" \
  'err 1 changed && [[ $(tail -n 1 <<< $OUT | jq -r .message) == "plan changed since it was shown (now $(jq -r .plan <<< $UP1)); run sfk up 640 --dry-run again" && ! -e $SD ]] && ! grep -q "^start" $LOG/aspire.log'
dh up 640 --dry-run --expect 0000000000000000 --json
t "--dry-run --expect of another plan: changed too" 'err 1 changed'
dh up 640 --expect $(jq -r .plan <<< $UP1) --json
t "up --expect of the plan shown starts the stack" '[[ $RC == 0 && -d $SD ]] && grep -q "^start --isolated --apphost $SD/" $LOG/aspire.log'
dh up 640 --dry-run --json
t "up --dry-run while running: noop, another plan" \
  '[[ $RC == 0 && $(steps) == "[\"noop\"]" ]] && one && [[ $(jq -r .plan <<< $(data)) != $(jq -r .plan <<< $UP1) ]]'
touch $CTL/ps.fail
dh up 640 --dry-run --json; t "up --dry-run when aspire ps fails: aspire-failed" 'err 1 aspire-failed'
dh down 640 --dry-run --json; DPF=$(data)
rm $CTL/ps.fail
t "down --dry-run when aspire ps fails: aspire-stop with running null" 'jq -e ".effects[0].step == \"aspire-stop\" and .effects[0].running == null" <<< $DPF >/dev/null'
dh up main --dry-run --json
t "up main --dry-run: no claude-settings or mirror, not --isolated, the usual ports" \
  '[[ $RC == 0 && $(steps) == "[\"ports\",\"aspire-start\",\"hooks\"]" ]] && jq -e --arg c "aspire start --apphost $S/Sample.Stack.AppHost --non-interactive --nologo" ".id == \"main\" and .effects[0].portStart == null and .effects[1].cmd == \$c" <<< $(data) >/dev/null'
dh up 640 --expect
t "--expect needs a value" '[[ $RC == 2 ]] && herr "--expect needs a value"'
dh down --dry-run
t "down --dry-run with nothing resolved: usage" '[[ $RC == 2 ]] && herr "no workspace resolved"'
: > $LOG/aspire.log
dh down 640 --dry-run --json
DOWN1=$(data)
t "down --dry-run of a running stack: the stop and its ports; what a hook made stays until rm" \
  '[[ $RC == 0 ]] && one && ! grep -q "^stop" $LOG/aspire.log && jq -e --argjson p $P640 --arg c "aspire stop --apphost $SD/Sample.Stack.AppHost --non-interactive --nologo" ".effects == [{step: \"aspire-stop\", cmd: \$c, running: true, portStart: \$p, portEnd: (\$p + 99), text: \"stops 640, frees ports \(\$p)-\(\$p + 99)\"}]
    and .notes == [{when: \"quotes=local\", rm: \"hookstub rm\", text: \"what \\\"quotes=local\\\" made stays until sfk rm 640\"}]" <<< $DOWN1 >/dev/null'
dh down 640 --expect 0000000000000000 --json
t "down --expect of another plan: changed, nothing stopped" 'err 1 changed && ! grep -q "^stop" $LOG/aspire.log'
dh down 640 --expect $(jq -r .plan <<< $DOWN1) --json
t "down --expect of the plan shown stops it" '[[ $RC == 0 ]] && grep -q "^stop --apphost $SD/" $LOG/aspire.log'
dh down 640 --dry-run --json
t "down --dry-run when stopped: noop" '[[ $RC == 0 && $(steps) == "[\"noop\"]" ]]'

print x > $WD/repos/quotes/untracked.txt
: > $LOG/git.log
dh rm 640 --dry-run --json
t "rm --dry-run of a dirty worktree: a blocked plan, exit 1, one result line, nothing removed" \
  '[[ $RC == 1 && -f $WD/repos/quotes/untracked.txt ]] && one && jq -e ".blocked == true and .problems == [{folder: \"quotes\", kind: \"uncommitted\", count: 1, text: \"quotes has uncommitted changes\"}]" <<< $(data) >/dev/null'
dh rm 640 --dry-run
t "rm --dry-run: every git status runs with --no-optional-locks" '[[ -s $LOG/git.log ]] && ! grep -v -- "--no-optional-locks" $LOG/git.log | grep -q .'
t "rm --dry-run (text) says it is blocked" '[[ $RC == 1 ]] && has "^  blocked +quotes has uncommitted changes$" && has "^blocked: --force removes it anyway$"'
dh rm 640 --force --dry-run --json
RMF=$(jq -r .plan <<< $(data))
t "rm --force --dry-run: not blocked, the same problems are what it loses" '[[ $RC == 0 ]] && jq -e ".blocked == false and .problems[0].kind == \"uncommitted\"" <<< $(data) >/dev/null'
print y > $WD/repos/api/untracked.txt
dh rm 640 --force --expect $RMF --json
t "rm --force --expect after another change: changed, nothing removed" 'err 1 changed && [[ -d $WD/repos/api ]]'
rm $WD/repos/quotes/untracked.txt $WD/repos/api/untracked.txt
dh up 640
jq '.hooks[0].rm = "echo {cfg:Secrets:dry}" | .rm.archive = ["*.md"]' $SJ0 > $SJ
print notes > $WD/NOTES.md
: > $LOG/aspire.log; : > $LOG/hooks.log
dh rm 640 --dry-run --json
RM1=$(data)
cp $SJ0 $SJ
t "rm --dry-run of a clean running stack: the steps in order, no hook run, nothing stopped or removed" \
  '[[ $RC == 0 && $(steps) == "[\"archive\",\"aspire-stop\",\"worktree\",\"worktree\",\"worktree\",\"rm-hooks\",\"delete\",\"registry\"]" && -d $WD/repos/api && -d $SD && ! -s $LOG/hooks.log && ! -e $H/.stackfork/archive/640 ]] && ! grep -q "^stop" $LOG/aspire.log && one'
t "rm --dry-run: the archive, each worktree, the rm hook unexpanded, what it deletes, the registry" \
  'jq -e --arg h $H --arg wd $WD --arg sd $SD --argjson p $P640 "(.effects[0] | .names == [\"NOTES.md\"] and .to == \"\(\$h)/.stackfork/archive/640\")
    and (.effects[2] | .folder == \"api\" and .path == \"\(\$wd)/repos/api\" and .branch == null and .force == false and .cmd == \"git -C \(\$h)/src/api worktree remove \(\$wd)/repos/api\")
    and .effects[5].hooks == [{when: \"quotes=local\", rm: \"echo {cfg:Secrets:dry}\"}] and .effects[6].paths == [\$sd, \$wd]
    and .effects[7].portStart == \$p and .problems == []" <<< $RM1 >/dev/null'
touch $CTL/ps.fail
dh rm 640 --dry-run --json
rm $CTL/ps.fail
t "rm --dry-run with a snapshot and aspire ps failing: aspire-failed" 'err 1 aspire-failed'
dh rm main --dry-run --json
t "rm main --dry-run: invalid-id" 'err 2 invalid-id'
C=$WD/repos/api dh rm 640 --dry-run
t "rm --dry-run from inside the workspace: usage" '[[ $RC == 2 ]] && herr "from outside"'
rm $WD/NOTES.md
dh rm 640 --force
t "dry run: workspace 640 removed" '[[ $RC == 0 && ! -e $WD ]]'
dh new 641
dh rm 641 --dry-run --json
RM2=$(data)
t "rm --dry-run of a never started workspace: worktrees, its folder and the registry" \
  '[[ $RC == 0 && $(steps) == "[\"worktree\",\"worktree\",\"worktree\",\"delete\",\"registry\"]" ]] && jq -e --arg wd $R/.workspaces/641 ".effects[3].paths == [\$wd]" <<< $RM2 >/dev/null'
dh rm 641 --expect $(jq -r .plan <<< $RM2) --json
t "rm --expect of the plan shown removes it" '[[ $RC == 0 && ! -e $R/.workspaces/641 ]] && [[ $(jq -r ".workspaces | has(\"641\")" $H/.stackfork/registry.json) == false ]]'
rm $S/services.jsonc; [[ -f $TMP/services.jsonc.dry ]] && cp $TMP/services.jsonc.dry $S/services.jsonc
rm $CTL/ps.json; [[ -f $TMP/ps.dry ]] && cp $TMP/ps.dry $CTL/ps.json

print "== rm"
print x > $WS1/repos/quotes/untracked.txt
dh rm 102
t "rm refuses a dirty worktree" '[[ $RC == 1 ]] && herr "quotes has uncommitted changes" && [[ -d $WS1/repos/quotes && -f $WS1/workspace.json ]] && jq -e ".workspaces | has(\"102\")" $H/.stackfork/registry.json >/dev/null'
dh rm 102 --json
t "rm --json of a dirty worktree: dirty, exit 1" 'err 1 dirty'
rm $WS1/repos/quotes/untracked.txt
( cd $WS1/repos/api && print "change" >> src/a.cs && git commit -qam "work" )
dh rm 102
t "rm refuses unpushed commits" '[[ $RC == 1 ]] && herr "api has commits on no remote branch" && [[ -d $WS1/repos/api ]]'
( cd $WS1/repos/web && git commit -q --allow-empty -m "detached work" )
dh rm 102
t "rm refuses unpushed commits on a detached HEAD too" '[[ $RC == 1 ]] && herr "web has commits on no remote branch"'
mkdir -p $H/.stackfork/run/102/Sample.Stack.AppHost
touch $CTL/ps.fail
dh rm 102 --force
rm $CTL/ps.fail
t "rm with a snapshot and aspire ps failing: refuses, removes nothing" '[[ $RC == 1 && -d $WS1/repos/api && -d $H/.stackfork/run/102 ]] && herr "unknown whether the stack is running" && jq -e ".workspaces | has(\"102\")" $H/.stackfork/registry.json >/dev/null'
jq --arg a $H/.stackfork/run/102/Sample.Stack.AppHost/Sample.Stack.AppHost.csproj '. + [{appHostPath: $a, status: "Running", dashboardUrl: "https://localhost:17500/login?t=x", appHostPid: 50010}]' $CTL/ps.json > $CTL/ps.new && mv $CTL/ps.new $CTL/ps.json
: > $LOG/aspire.log
WORK_SHA=$(git -C $WS1/repos/api rev-parse HEAD)
dh rm 102 --force
t "rm --force stops the running stack first" '[[ $RC == 0 ]] && grep -qx "stop --apphost $H/.stackfork/run/102/Sample.Stack.AppHost --non-interactive --nologo" $LOG/aspire.log'
t "rm --force removes worktrees, snapshot, folder and registry entry" \
  '[[ ! -e $WS1 && ! -e $H/.stackfork/run/102 ]] && ! wt_list api | grep -q 102 && [[ $(jq -r ".workspaces | has(\"102\")" $H/.stackfork/registry.json) == false ]]'
t "rm --force keeps the branch and its commits" '[[ $(git -C $R/api rev-parse refs/heads/feature/102) == $WORK_SHA ]] && has "branches kept: api feature/102"'

: > $LOG/aspire.log; : > $LOG/hooks.log
C=$WS/repos/api dh rm 101-demo
t "rm from inside the workspace refuses and touches nothing" \
  '[[ $RC == 2 ]] && herr "run .stackfork rm 101-demo. from outside $WS" && [[ -f $WS/workspace.json && -d $WS/repos/api ]] && ! grep -q "^stop" $LOG/aspire.log'
print notes > $WS/notes.md; mkdir -p $WS/repos/extra && print x > $WS/repos/extra/x.cs
dh rm 101-demo
t "rm refuses when the folder holds things new did not create" \
  '[[ $RC == 1 ]] && herr "the folder also holds notes.md, repos/extra" && [[ -f $WS/notes.md && -d $WS/repos/api ]]'
rm -rf $WS/notes.md $WS/repos/extra
dh rm 101-demo
t "rm of a clean workspace whose HEADs are on origin: stops its stack, removes everything" \
  '[[ $RC == 0 && ! -e $WS && ! -e $SNAP ]] && grep -qx "stop --apphost $SNAP/Sample.Stack.AppHost --non-interactive --nologo" $LOG/aspire.log && [[ $(jq -r ".workspaces | has(\"101-demo\")" $H/.stackfork/registry.json) == false ]]'
t "rm runs the rm hooks once, after stopping the stack, in the snapshot it then deletes (a refused rm runs none)" \
  '[[ $(<$LOG/hooks.log) == "rm|101-demo|$WS|23000|$SNAP/Sample.Stack.AppHost|$LS|$SNAP" && $(grep -m1 "^hook rm\|^stop" $LOG/aspire.log) == "stop --apphost $SNAP/"* ]]'
t "rm without --force keeps branches too" '[[ -n $(git -C $R/api rev-parse -q --verify refs/heads/feature/101-demo) && -n $(git -C $R/quotes rev-parse -q --verify refs/heads/feature/101-demo) ]]'
dh rm 101-demo
t "rm of an unknown workspace fails" '[[ $RC == 1 ]] && herr "no workspace .101-demo."'

git init -q --bare -b main $O/sub.git
rm -rf $TMP/sub && git clone -q $O/sub.git $TMP/sub 2>/dev/null \
  && ( cd $TMP/sub && print sub > s.txt && git add -A && git commit -qm sub && git push -q origin main 2>/dev/null )
rm -rf $TMP/adv && git clone -q -b main $O/quotes.git $TMP/adv 2>/dev/null \
  && ( cd $TMP/adv && git -c protocol.file.allow=always submodule add -q $O/sub.git libs/sub && git commit -qm "add sub" && git push -q origin main 2>/dev/null )
rm -rf $TMP/sub $TMP/adv
dh new 105
SUBWT=$R/.workspaces/105/repos/quotes
( cd $SUBWT && git -c protocol.file.allow=always submodule -q update --init && print work >> libs/sub/s.txt && git -C libs/sub commit -qam "sub work" \
  && git add libs/sub && git commit -qm "bump sub" && git push -q origin HEAD:refs/heads/feature/105 && git fetch -q origin ) >/dev/null 2>&1
dh rm 105
t "rm refuses a populated submodule whose commit is on no remote (superproject pushed and clean)" \
  '[[ $RC == 1 ]] && herr "quotes has a submodule with commits on no remote branch" && ! herr "uncommitted|quotes has commits" && [[ -f $SUBWT/libs/sub/s.txt ]]'
git -C $SUBWT/libs/sub push -q origin HEAD:refs/heads/work 2>/dev/null && git -C $SUBWT/libs/sub fetch -q origin
dh rm 105
t "rm without --force removes a clean worktree with a pushed, populated submodule" '[[ $RC == 0 && ! -e $R/.workspaces/105 ]] && ! wt_list quotes | grep -q 105'

dh new 106
WSN=$R/.workspaces/106
git -C $WSN/repos/api worktree add -q -b claude/x $WSN/repos/api/.claude/worktrees/x 2>/dev/null
print work > $WSN/repos/api/.claude/worktrees/x/new.txt
dh rm 106
t "rm refuses a worktree that holds another worktree (a Claude session's .claude/worktrees/*)" \
  '[[ $RC == 1 ]] && herr "api holds other worktrees: $WSN/repos/api/.claude/worktrees/x" && [[ -f $WSN/repos/api/.claude/worktrees/x/new.txt ]]'
git -C $R/api worktree remove --force $WSN/repos/api/.claude/worktrees/x && git -C $R/api branch -qD claude/x && rm -rf $WSN/repos/api/.claude
cp $R/api/.git/info/exclude $TMP/exclude 2>/dev/null || : > $TMP/exclude
print -l "docs/plans/" "bin/" "bundle/" "*.log" >> $R/api/.git/info/exclude
mkdir -p $WSN/repos/api/docs/plans $WSN/repos/api/bin && print plan > $WSN/repos/api/docs/plans/p.md && print x > $WSN/repos/api/bin/a.dll && print x > $WSN/repos/api/run.log
dh rm 106
t "rm refuses ignored files that are not build output, and names only those" \
  '[[ $RC == 1 ]] && herr "api has ignored files that are not build output: docs/plans" && ! herr "bin|run.log" && [[ -f $WSN/repos/api/docs/plans/p.md ]]'
mkdir -p $WSN/.claude/plans $WSN/.playwright-cli $WSN/.vscode && print x > $WSN/.claude/plans/p.md && print x > $WSN/.playwright-cli/page.yml && print '{}' > $WSN/.vscode/settings.json
print x > $WSN/notes.log && print x > $WSN/.DS_Store
dh rm 106
t "rm refuses a .claude file new did not write and a workspace-folder entry only a worktree's build-output names cover (.vscode, *.log)" \
  '[[ $RC == 1 ]] && herr "the folder also holds .*\.claude/plans/p\.md" && herr "\.playwright-cli" && herr "\.vscode" && herr "notes\.log" && ! herr "DS_Store"'
rm -rf $WSN/.claude/plans
jq '.rm.disposable = ["plans", ".playwright-*", ".vscode", "*.log"]' $SJ0 > $SJ
dh rm 106
cp $SJ0 $SJ
t "rm.disposable adds names rm deletes without asking, in the worktrees and in the workspace folder" '[[ $RC == 0 && ! -e $WSN ]] && ! wt_list api | grep -q 106'
dh new 106
mkdir -p $WSN/repos/api/bin $WSN/repos/api/bundle && print x > $WSN/repos/api/bin/a.dll && print x > $WSN/repos/api/run.log && print x > $WSN/repos/api/bundle/b.js
dh rm 106
cp $TMP/exclude $R/api/.git/info/exclude
t "rm without --force removes a workspace whose only ignored files are build output" '[[ $RC == 0 && ! -e $WSN ]] && ! wt_list api | grep -q 106'
dh new 106
mkdir -p $WSN/notes/sub && print a > $WSN/notes/sub/n.md && print b > $WSN/HANDOFF.md
dh rm 106
t "rm refuses root entries rm.archive doesn't name" \
  '[[ $RC == 1 ]] && herr "the folder also holds .*notes" && herr "HANDOFF\.md"'
jq '.rm.archive = ["notes", "*.md"]' $SJ0 > $SJ
dh rm 106
cp $SJ0 $SJ
t "rm.archive: rm takes the named root entries as its own and copies them to the archive first" \
  '[[ $RC == 0 && ! -e $WSN ]] && has "^archived HANDOFF\.md, notes/ to $H/.stackfork/archive/106/20" && [[ $(cat $H/.stackfork/archive/106/*/notes/sub/n.md) == a && $(cat $H/.stackfork/archive/106/*/HANDOFF.md) == b ]]'

X=(STACKFORK_HOME=$H/.stackfork) dh new 107
t "new with STACKFORK_HOME set writes it into the workspace's Claude env" '[[ $RC == 0 && $(jq -r .env.STACKFORK_HOME $R/.workspaces/107/.claude/settings.local.json) == $H/.stackfork ]]'
SUBWT=$R/.workspaces/107/repos/quotes
( cd $SUBWT && git -c protocol.file.allow=always submodule -q update --init && print stash >> libs/sub/s.txt && git -C libs/sub stash -q ) >/dev/null 2>&1
dh rm 107
t "rm refuses a submodule with a stash" '[[ $RC == 1 ]] && herr "quotes has a submodule with commits on no remote branch or a stash" && ! herr "uncommitted"'
( cd $SUBWT && git -C libs/sub stash drop -q && git submodule -q deinit --all ) >/dev/null 2>&1
dh rm 107
t "rm without --force removes a worktree whose submodule was deinited (git needs --force for its modules folder)" \
  '[[ $RC == 0 && ! -e $R/.workspaces/107 ]] && ! wt_list quotes | grep -q 107'

dh new 103
t "new after rm reuses window 23000" '[[ $RC == 0 ]] && jq -e ".workspaces[\"103\"].portStart == 23000" $H/.stackfork/registry.json >/dev/null'
jq '{id, pbi: 103, created, root, portStart: 23000, portCount: 100, stack, repos: {Api: .repos.api, QuoteSvc: .repos.quotes, Web: .repos.web}}' \
  $R/.workspaces/103/workspace.json > $TMP/ws.json && mv $TMP/ws.json $R/.workspaces/103/workspace.json
dh path quotes --ws 103
t "an old workspace.json (repos under keys) still works: path" '[[ $RC == 0 && $OUT == $R/.workspaces/103/repos/quotes ]]'
dh ls --json
t "an old workspace.json still works: ls" '[[ $RC == 0 && $(jq -c ".[] | select(.id == \"103\") | [.portStart, .portEnd]" <<< $(data)) == "[23000,23099]" ]]'

print "== gc"
dh new 104
rm -rf $R/.workspaces/104
mkdir -p $H/.stackfork/run/104/Sample.Stack.AppHost $H/.stackfork/run/888/Sample.Stack.AppHost $H/.stackfork/run/103/Sample.Stack.AppHost
print quotes=local > $H/.stackfork/run/104/hooks.done
git -C $R/api worktree add -q --detach $TMP/elsewhere origin/development && rm -rf $TMP/elsewhere
GC_PORT=$(jq '.workspaces["104"].portStart' $H/.stackfork/registry.json)
: > $LOG/hooks.log; : > $LOG/aspire.log
dh gc
t "gc asks aspire ps once" '[[ $(grep -c "^ps " $LOG/aspire.log) == 1 ]]'
t "gc drops registry entries whose folder is gone" '[[ $RC == 0 ]] && has "dropped registry entry 104" && [[ $(jq -r ".workspaces | keys | join(\" \")" $H/.stackfork/registry.json) == "103" ]]'
t "gc runs the rm hooks for a dropped workspace, in its snapshot" \
  '[[ $(<$LOG/hooks.log) == "rm|104|$R/.workspaces/104|$GC_PORT|$H/.stackfork/run/104/Sample.Stack.AppHost|$LS|$H/.stackfork/run/104" ]]'
t "gc prunes the gone workspace's worktrees" '! wt_list api | grep -q 104 && ! wt_list quotes | grep -q 104 && wt_list api | grep -q 103 && has "^api: pruned $R/.workspaces/104/repos/api$"'
t "gc leaves stale worktree entries outside .workspaces alone" 'wt_list api | grep -qx $TMP/elsewhere && ! has elsewhere'
git -C $R/api worktree prune
t "gc removes orphaned snapshots that are not running" '[[ ! -e $H/.stackfork/run/104 && ! -e $H/.stackfork/run/888 ]]'
t "gc keeps a running orphan's snapshot and a registered workspace's snapshot" '[[ -d $H/.stackfork/run/777 && -d $H/.stackfork/run/103 ]] && has "kept snapshot 777: its stack is running"'
mkdir -p $H/.stackfork/run/889
touch $CTL/ps.fail
dh gc
rm $CTL/ps.fail
t "gc with aspire ps failing leaves every snapshot alone and exits non-zero" '[[ $RC == 1 && -d $H/.stackfork/run/889 && -d $H/.stackfork/run/777 ]] && herr "snapshots left alone"'
touch $CTL/ps.fail
dh gc --json
rm $CTL/ps.fail
t "gc --json with aspire ps failing: an aspire-failed warning, then the result, exit 1" \
  '[[ $RC == 1 && $(tail -n 1 <<< $OUT | jq -r .type) == result ]] && ev ".type == \"warning\" and .code == \"aspire-failed\""'
# a killed owner's lock whose pid now belongs to a live process (this shell)
print $$ > $H/.stackfork/registry.lock && touch -t 202001010000 $H/.stackfork/registry.lock
SECONDS=0
dh gc --json
t "a registry.lock older than 30 s is taken over even when its pid is alive" '[[ $RC == 0 && SECONDS -lt 5 && ! -e $H/.stackfork/registry.lock && ! -e $H/.stackfork/run/889 ]]'
t "gc --json: the removed snapshot as a progress event and in the data" \
  'ev ".type == \"progress\" and .step == \"snapshot\" and .id == \"889\"" && jq -e ".snapshots == [\"889\"] and .removed == []" <<< $(data) >/dev/null'

dh new 112
rm -rf $R/.workspaces/112
mkdir -p $H/.stackfork/run/112/Sample.Stack.AppHost && print quotes=local > $H/.stackfork/run/112/hooks.done
: > $LOG/hooks.log
touch $CTL/ps.fail
dh gc
rm $CTL/ps.fail
t "gc keeps a gone workspace's entry and snapshot while it can't tell whether its stack runs, and runs no rm hook" \
  '[[ ! -s $LOG/hooks.log && -f $H/.stackfork/run/112/hooks.done ]] && has "kept registry entry 112" && jq -e ".workspaces | has(\"112\")" $H/.stackfork/registry.json >/dev/null'
dh gc
t "the next gc, with the stack known to be stopped, runs its rm hooks, then drops the entry and the snapshot" \
  '[[ $RC == 0 && $(cut -d"|" -f1,2 $LOG/hooks.log) == "rm|112" && ! -e $H/.stackfork/run/112 ]] && jq -e ".workspaces | has(\"112\") | not" $H/.stackfork/registry.json >/dev/null'

git -C $R/api worktree add -q --detach $TMP/victim origin/development
jq --arg v $TMP/victim '.repos.Evil = {folder: $v, base: "development", path: $v}' $R/.workspaces/103/workspace.json > $TMP/ws.json \
  && mv $TMP/ws.json $R/.workspaces/103/workspace.json
rm -rf "$(sed 's/^gitdir: //' $R/.workspaces/103/repos/quotes/.git)"
dh rm 103
t "rm refuses a worktree an earlier rm left half-removed" '[[ $RC == 1 ]] && herr "quotes is no longer a git worktree" && [[ -d $R/.workspaces/103/repos/api ]]'
dh rm 103 --force
t "rm --force finishes a half-removed workspace" '[[ $RC == 0 && ! -e $R/.workspaces/103 ]] && [[ $(jq -r ".workspaces | has(\"103\")" $H/.stackfork/registry.json) == false ]]'
t "rm --force drops the half-removed worktree's entry from the main checkout" '! wt_list quotes | grep -q 103'
t "a workspace.json folder that is a path is ignored (the worktree it names survives rm --force)" '[[ -f $TMP/victim/README.md ]] && wt_list api | grep -qx $TMP/victim'
git -C $R/api worktree remove $TMP/victim
t "final rm leaves the main checkouts with only their own worktree" \
  '[[ $RC == 0 && $(wt_list api | wc -l) -eq 1 && $(wt_list quotes | wc -l) -eq 1 && $(wt_list web | wc -l) -eq 1 ]]'
t "main checkouts were never modified" \
  '[[ -z $(git -C $R/api status --porcelain) && $(git -C $R/api symbolic-ref --short HEAD) == feature/main-work && -z $(git -C $R/quotes status --porcelain) && -z $(git -C $R/web status --porcelain) ]]'

print "== a stack of config files only"
cp $SJ $TMP/sj.keep
jq 'del(.appHost)' $SJ > $TMP/sj.json && mv $TMP/sj.json $SJ
GH=$H/.stackfork/apphosts/sample/AppHost
dh aspire resource web restart
t "main's AppHost is generated outside the stack and names it" '[[ -f $GH/AppHost.csproj && -f $GH/AppHost.cs && $(jq -r .StackDir $GH/stackfork.json) == $S ]] && grep -q "Stackfork.Hosting" $GH/AppHost.csproj && [[ ! -e $S/AppHost ]]'
t "aspire runs that AppHost" 'grep -q -- "--apphost $GH" $LOG/aspire.log'
t "the port range is below the workspaces" '[[ $(jq -r .ASPIRE_PROXYLESS_ENDPOINT_PORT_RANGE $GH/appsettings.json) == "10000-22999" ]]'
t "with no nuget.config of the stack's own it restores from nuget.org alone, not the machine's feeds" \
  'grep -q "<clear />" $GH/nuget.config && [[ $(grep -c "<add " $GH/nuget.config) == 1 ]] && grep -q "https://api.nuget.org/v3/index.json" $GH/nuget.config'
print -r -- '<configuration><packageSources><add key="own" value="https://example.test/v3/index.json" /></packageSources></configuration>' > $S/nuget.config
dh aspire ps
rm $S/nuget.config
t "the stack's own nuget.config is used instead" 'grep -q "example.test" $GH/nuget.config && ! grep -q "<clear />" $GH/nuget.config'
dh aspire ps
t "and nuget.org alone again once the stack drops it" 'grep -q "<clear />" $GH/nuget.config && ! grep -q "example.test" $GH/nuget.config'
cp $TMP/sj.keep $SJ

print "== stack.jsonc, config.json, stacks"
CF=$H/.stackfork/config.json
with_stack() { jq "$1" $SJ0 > $SJ; dh path api; cp $SJ0 $SJ }
with_stack '.nope = 1'
t "an unknown top-level key in stack.jsonc fails, naming the file and the key" '[[ $RC == 1 && $ERR == "stackfork: $SJ: unknown key \"nope\"" ]]'
with_stack '.repos[1].nope = 1'
t "an unknown key in a repo names its place" '[[ $RC == 1 ]] && herr "unknown key \"repos\[1\]\.nope\"$"'
with_stack '.hooks[0].nope = 1'
t "an unknown key in a hook names its place" '[[ $RC == 1 ]] && herr "unknown key \"hooks\[0\]\.nope\"$"'
with_stack '.snapshot.nope = 1'
t "an unknown key in a CLI section names its place" '[[ $RC == 1 ]] && herr "unknown key \"snapshot\.nope\"$"'
with_stack 'del(.appHost)'
t "no appHost: a stack of config files only loads" '[[ $RC == 0 && $OUT == $R/api ]]'
with_stack '.hooks[0].when = {x: 1} | .hooks[0].up = 42'
t "the library's sections are skipped, whatever they hold: a hook's when and up" '[[ $RC == 0 && $OUT == $R/api ]]'
with_stack '.switches = {quotes: {}}'
t "\"switches\" in stack.jsonc fails: it moved to externals.jsonc or a service's uses.envByTarget" \
  '[[ $RC == 1 && $ERR == "stackfork: $SJ: \"switches\" moved to externals.jsonc (shared systems) or a service'"'"'s uses.envByTarget" ]]'
with_stack '.repos[0].key = "Api"'
t "repos[].key is gone: an unknown key" '[[ $RC == 1 ]] && herr "unknown key \"repos\[0\]\.key\"$"'
with_stack '.repos[2].nodeModules = true'
t "repos[].nodeModules is gone: an unknown key" '[[ $RC == 1 ]] && herr "unknown key \"repos\[2\]\.nodeModules\"$"'
with_stack '.workspace.idPattern = "("'
t "a workspace.idPattern that is no regex fails, naming it" '[[ $RC == 1 ]] && herr "\"workspace.idPattern\" is not a valid regular expression$"'
with_stack '.rm.nope = 1'
t "an unknown key in rm names its place" '[[ $RC == 1 ]] && herr "unknown key \"rm\.nope\"$"'
jq 'del(.workspace)' $SJ0 > $SJ
dh ls abc-x; LS_DEF=$RC/$ERR
dh ls -x; LS_DASH=$RC
dh ls ABC; LS_UP=$ERR
cp $SJ0 $SJ
t "the default id pattern takes letters first and refuses capitals" \
  '[[ $LS_DEF == "1/stackfork: no workspace '"'"'abc-x'"'"'" && $LS_DASH == 2 ]] && [[ $LS_UP == *"invalid workspace id '"'"'ABC'"'"': want ^[a-z0-9][a-z0-9-]*\$ and at most 24 chars"* ]]'
dh ls abc-x
t "the stack's own idPattern refuses what the default takes, naming itself and stack.jsonc" '[[ $RC == 2 && $ERR == *"invalid workspace id '"'"'abc-x'"'"': want ^[0-9]+(-[a-z0-9]+)*\$ and at most 24 chars (workspace in $SJ)" ]]'
jq '.workspace = {idPattern: "^t[0-9]+$", idMax: 4}' $SJ0 > $SJ
dh ls t123; T123=$ERR
dh ls t1234; T1234=$ERR
dh new main; NEWMAIN=$ERR
cp $SJ0 $SJ
t "workspace.idMax caps the length" '[[ $T123 == *"no workspace '"'"'t123'"'"'"* && $T1234 == *"invalid workspace id '"'"'t1234'"'"'"* ]]'
t "main is never a workspace id, whatever the pattern" '[[ $NEWMAIN == *"invalid workspace id '"'"'main'"'"': it names the main stack"* ]]'
mkdir -p $R/Victim
jq '.workspace = {idPattern: "^[0-9]+"}' $SJ0 > $SJ
dh rm "1/../../Victim" --force; RM_ESC=$RC/$ERR
dh new "1;touch $TMP/pwned"; NEW_SH=$RC
dh new "1/../x"; NEW_ESC=$RC
cp $SJ0 $SJ
t "an id that is a path or a shell word is refused whatever idPattern allows: rm and new touch nothing outside .workspaces" \
  '[[ $RM_ESC == "2/stackfork: invalid workspace id '"'"'1/../../Victim'"'"': only letters, digits"* && $NEW_SH == 2 && $NEW_ESC == 2 && -d $R/Victim && ! -e $TMP/pwned && ! -e $R/x && ! -e $R/.workspaces/1 ]]'
rmdir $R/Victim
jq '.workspace.idPattern = "^[a-z0-9]+$"' $SJ0 > $SJ
dh new constructor; NEW_CTOR=$RC
dh rm constructor; RM_CTOR=$RC
cp $SJ0 $SJ
t "an id named like an Object.prototype member is a plain id (new, rm)" '[[ $NEW_CTOR == 0 && $RM_CTOR == 0 && ! -e $R/.workspaces/constructor ]]'
with_stack '.root = "../elsewhere"'
t "root is relative to the stack folder (the default is ..)" '[[ $RC == 0 && $OUT == $R/elsewhere/api ]]'
{ print -r -- '// a comment'; cat $SJ0 } > $SJ; dh path api; cp $SJ0 $SJ
t "stack.jsonc takes comments" '[[ $RC == 0 && $OUT == $R/api ]]'

cat > $S/services.jsonc <<'EOF2'
// services
{ "services": {
  "a": { "project": "api/api.csproj", "ports": { "http": 5000 }, "workspacePorts": { "http": 2 } },
  "b": { "command": "sample-cmd", "ports": { "tcp": 6000 } },
  "c": { "yarn": "web" }
} }
EOF2
jq '.vpn = "SAMPLE-VPN" | .tools = ["no-such-tool"] | .doctor.required = ["rabbitmq-local"]' $SJ0 > $SJ
cp $CF $TMP/config.json && jq '.ports = {start: 20000, windowSize: 100, maxWindows: 70}' $TMP/config.json > $CF
dh doctor
cp $TMP/config.json $CF; cp $SJ0 $SJ
t "doctor checks the stack's tools and what its services run: yarn and a command's command" \
  '[[ $RC == 1 ]] && has "^FAIL  no-such-tool \(missing, or .no-such-tool --version. fails\)$" && has "^FAIL  sample-cmd \(missing" && has "^ok    yarn 1.22.22$" && has "^ok    dotnet [0-9]+\."'
mac && t "doctor checks the VPN stack.jsonc names" 'has "^FAIL  VPN SAMPLE-VPN not connected$"'
t "doctor.required: a local system that is down is FAIL, not off" 'has "^FAIL  rabbitmq-local +localhost:9  unreachable$" && has "^off   redis-off "'
t "doctor: main's range overlapping the pool in config.json is FAIL" 'has "^FAIL  main ports 10000-22999 overlap the workspace pool 20000-26999 \(ports in config.json\)$"'

mkdir -p $S/scripts && print keep > $S/scripts/keep.sh && print secret > $S/scripts/secret.txt && print root > $S/secret.txt
jq '.snapshot.skip += ["scripts/secret.txt"]' $SJ0 > $SJ
dh new 111
dh up 111
cp $SJ0 $SJ
SNAP111=$H/.stackfork/run/111
P111=$(jq '.workspaces["111"].portStart' $H/.stackfork/registry.json)
t "the window's proxyless range starts past the largest workspacePorts offset in services.jsonc" \
  '[[ $RC == 0 && $(jq -r .ASPIRE_PROXYLESS_ENDPOINT_PORT_RANGE $SNAP111/Sample.Stack.AppHost/appsettings.Workspace.json) == 23003-23099 ]]'
t "snapshot.skip leaves out that path, not the name elsewhere; secrets.jsonc and .playwright-cli stay out" \
  '[[ -f $SNAP111/scripts/keep.sh && ! -e $SNAP111/scripts/secret.txt && -f $SNAP111/secret.txt && ! -e $SNAP111/secrets.jsonc && ! -e $SNAP111/.playwright-cli && -f $SNAP111/stack.jsonc ]]'
jq '.workspaces["111"] |= del(.portStart)' $H/.stackfork/registry.json > $TMP/reg.json && mv $TMP/reg.json $H/.stackfork/registry.json
: > $LOG/hooks.log
dh rm 111
t "rm of a workspace whose registry entry lost its portStart takes the one in the snapshot" '[[ $RC == 0 && $(cut -d"|" -f4 $LOG/hooks.log) == $P111 && $P111 == <-> ]]'
rm -rf $S/scripts/keep.sh $S/scripts/secret.txt $S/secret.txt $S/services.jsonc

O2=$R/Other.Stack
mkdir -p $O2/Other.AppHost $O2/skills/other-skill && print '# other' > $O2/skills/other-skill/SKILL.md
jq -n '{name: "Other", appHost: "Other.AppHost", repos: [{folder: "api", base: "development"}], skills: ["skills/other-skill"]}' > $O2/stack.jsonc
mkdir -p $T/nowhere && dh stacks add $T/nowhere
t "stacks add of a folder without stack.jsonc fails and registers nothing" '[[ $RC == 1 ]] && herr "stack.jsonc not found" && [[ $(jq -c ".stacks | keys" $CF) == "[\"sample\"]" ]]'
dh stacks add $O2 --name other
t "stacks add registers the stack in config.json and keeps the default" \
  '[[ $RC == 0 ]] && jq -e --arg o $O2 ".stacks.other == \$o and .default == \"sample\"" $CF >/dev/null && has "^stack other: $O2$"'
t "stacks add links the stack's skills into ~/.claude/skills" \
  '[[ -L $H/.claude/skills/other-skill && $(readlink $H/.claude/skills/other-skill) == $O2/skills/other-skill ]] && has "^skill $H/.claude/skills/other-skill -> $O2/skills/other-skill$"'
t "stacks add also links the package's own stackfork skill" '[[ -L $H/.claude/skills/stackfork && $(readlink $H/.claude/skills/stackfork) == $PKGDIR/skills/stackfork ]]'
t "stacks add links the package's stackfork-init skill next to it" \
  '[[ -L $H/.claude/skills/stackfork-init && $(readlink $H/.claude/skills/stackfork-init) == $PKGDIR/skills/stackfork-init ]] && has "^skill $H/.claude/skills/stackfork-init -> $PKGDIR/skills/stackfork-init$"'
dh stacks add $O2 --name other
t "stacks add again relinks and changes nothing else" '[[ $RC == 0 && -L $H/.claude/skills/other-skill && $(jq -c ".stacks | keys" $CF) == "[\"other\",\"sample\"]" ]]'
mkdir -p $TMP/my-skill && rm $H/.claude/skills/other-skill && ln -s $TMP/my-skill $H/.claude/skills/other-skill
dh stacks add $O2 --name other
t "stacks add leaves a link of the user's own (to another folder) alone and warns" \
  '[[ $RC == 0 && $(readlink $H/.claude/skills/other-skill) == $TMP/my-skill ]] && has "other-skill exists and is not a stackfork link"'
rm $H/.claude/skills/other-skill && ln -s $TMP/gone-skill $H/.claude/skills/other-skill
dh stacks add $O2 --name other
t "stacks add replaces a link that leads nowhere" '[[ $RC == 0 && $(readlink $H/.claude/skills/other-skill) == $O2/skills/other-skill ]]'
dh stacks add $O2 --name third
t "a folder registers under one name only" '[[ $RC == 1 ]] && herr "already stack .other."'
dh stacks
t "stacks lists each stack, its folder and the default" '[[ $RC == 0 ]] && has "^sample  $S  \(default\)$" && has "^other   $O2$"'
dh ls
t "ls with two stacks: a stack column and a main row for each" '[[ $RC == 0 ]] && has "^main +[a-z]+ +sample +main ports$" && has "^main +stopped +other +main ports$"'
dh new 110 --stack other
t "new --stack: the workspace is in that stack (registry, its repos only)" \
  '[[ $RC == 0 && -d $R/.workspaces/110/repos/api && ! -e $R/.workspaces/110/repos/quotes ]] && jq -e ".workspaces[\"110\"].stack == \"other\"" $H/.stackfork/registry.json >/dev/null'
dh new 110
t "an id is unique on the machine, whatever the stack" '[[ $RC == 1 ]] && herr "already exists"'
dh ls --stack other --json
t "ls --stack lists that stack's main and workspaces only" '[[ $RC == 0 && $(jq -c "[.[] | [.id, .stack]]" <<< $(data)) == "[[\"main\",\"other\"],[\"110\",\"other\"]]" ]]'
dh ls main --diff quotes --stack other
t "ls main --diff --stack: that stack's repos (other has no quotes)" '[[ $RC == 1 ]] && herr "no repo .quotes. in main"'
dh ls main --diff api --stack other --json
t "ls main --diff --stack: a repo of that stack" '[[ $RC == 0 ]] && jq -e --arg p $R/api ".id == \"main\" and .folder == \"api\" and .path == \$p" <<< $(data) >/dev/null'
X=(STACKFORK_WS=110) dh path quotes
t "a workspace's commands use the stack it was made in" '[[ $RC == 1 ]] && herr "unknown repo .quotes. \(one of api\)"'
C=$O2 dh ext
t "ext from inside a stack folder uses that stack" '[[ $RC == 1 ]] && herr "$O2/secrets.jsonc not found"'
X=(STACKFORK_STACK=other) dh ext
t "STACKFORK_STACK picks the stack" '[[ $RC == 1 ]] && herr "$O2/secrets.jsonc not found"'
dh ext sql-dev --stack sample
t "--stack picks the stack" '[[ $RC == 0 ]] && has "^address     192\.0\.2\.1:1433$"'
dh ext --stack nope
t "--stack of an unknown stack fails" '[[ $RC == 1 ]] && herr "no stack .nope."'
dh stacks rm other
t "stacks rm drops the entry and its skill links" \
  '[[ $RC == 0 && $(jq -c ".stacks | keys" $CF) == "[\"sample\"]" && ! -e $H/.claude/skills/other-skill ]] && [[ $(jq -r .default $CF) == sample ]]'
dh ls --json
t "ls still shows a workspace whose stack was removed, as unknown" '[[ $RC == 0 && $(jq -c ".[] | select(.id == \"110\") | [.stack, .state]" <<< $(data)) == "[\"other\",\"unknown\"]" ]]'
dh rm 110
t "a command on such a workspace names the stack to add back" '[[ $RC == 1 ]] && herr "workspace 110 is in stack .other., which is not registered"'
dh stacks add $O2 --name other
dh rm 110
t "rm of a workspace in another stack" '[[ $RC == 0 && ! -e $R/.workspaces/110 ]]'
dh stacks rm other
rm -rf $O2

print "== modules, settings, heal"
CF=$H/.stackfork/config.json
dh --version --json
t "--version --json: version, contract, schema and mode" '[[ $(data) == "{\"version\":\"$V\",\"contract\":3,\"schema\":1,\"mode\":\"local\",\"modeSource\":\"default\"}" ]]'
dh modules --json
t "modules --json: five modules, stack required, playwright off and Claude sessions on by default" \
  '[[ $(jq -c "[.[] | [.name, .required, .on, .source, .state]]" <<< $(data)) == "[[\"stack\",true,true,\"default\",\"ready\"],[\"ports\",false,true,\"default\",\"ready\"],[\"targets\",false,true,\"default\",\"ready\"],[\"playwright\",false,false,\"default\",\"off\"],[\"sessions\",false,true,\"default\",\"ready\"]]" ]]'
X=(CLAUDECODE=1) dh modules enable playwright
t "modules enable is refused inside a Claude session" '[[ $RC == 1 ]] && herr "run by the human" && ! jq -e .modules $CF >/dev/null'
X=(CLAUDECODE=1) dh stacks add $S --name again
t "stacks add is refused inside a Claude session" '[[ $RC == 1 ]] && herr "run by the human" && [[ $(jq -c ".stacks | keys" $CF) == "[\"sample\"]" ]]'
X=(CLAUDECODE=1) dh stacks rm sample --json
t "stacks rm too, with code human-only" '[[ $RC == 1 ]] && ev ".type == \"error\" and .code == \"human-only\""'
dh modules disable stack
t "stack can't be disabled" '[[ $RC == 2 ]] && herr "always on"'
dh modules disable ports --json
t "ports can't be disabled yet: not-built" '[[ $RC == 1 ]] && ev ".code == \"not-built\""'
dh modules disable targets
t "modules disable saves the switch in config.json" '[[ $RC == 0 && $(jq -c .modules $CF) == "{\"targets\":false}" ]] && has "^targets +off$"'
dh doctor --json
t "with targets off doctor runs no login and no host check: every external system is off" \
  'jq -e "([.checks[] | select(.name == \"sql-dev\" or .name == \"dev-quotes\" or .name == \"local-quotes\") | .status] | length == 3 and all(. == \"off\")) and ([.checks[] | select(.detail == \"reachable\" or .detail == \"unreachable\")] | length == 0)" <<< $(data) >/dev/null'
dh modules enable targets
t "modules enable saves it back" '[[ $(jq -c .modules $CF) == "{\"targets\":true}" ]]'
dh settings set ui.theme dark
t "settings set writes config.json" '[[ $RC == 0 && $(jq -r .ui.theme $CF) == dark ]]'
dh settings set ui.port 99999
t "settings set refuses a bad value" '[[ $RC == 2 ]] && herr "not a port" && ! jq -e .ui.port $CF >/dev/null'
dh settings set nope 1
t "settings set refuses an unknown key" '[[ $RC == 2 ]] && herr "unknown setting"'
X=(CLAUDECODE=1) dh settings set ui.theme light
t "settings set is free inside a Claude session" '[[ $RC == 0 && $(jq -r .ui.theme $CF) == light ]]'
dh settings --json
t "settings --json fills in the defaults" '[[ $(jq -c "[.ui.port, .ports.start]" <<< $(data)) == "[7311,23000]" ]]'
( for i in 1 2 3 4 5; do env -i HOME=$H PATH=$TPATH $BIN settings set open.o$i "cmd $i" >/dev/null & done; wait )
t "concurrent settings set calls all keep their change" 'jq -e ".open | has(\"o1\") and has(\"o2\") and has(\"o3\") and has(\"o4\") and has(\"o5\") and has(\"code\")" $CF >/dev/null'
jq 'del(.ui, .modules, .open.o1, .open.o2, .open.o3, .open.o4, .open.o5)' $CF > $TMP/cf.json && cp $TMP/cf.json $CF
( cd $T && env -i HOME=$T/fresh-home PATH=$TPATH $BIN --help ) >$LOG/.out 2>&1
t "--help works on a fresh machine" '[[ $? == 0 ]] && grep -q "stackfork modules" $LOG/.out'
( cd $T && env -i HOME=$T/fresh-home PATH=$TPATH $BIN modules --json ) >$LOG/.out 2>&1
OUT=$(<$LOG/.out)
t "modules --json with no stack registered: targets unknown" '[[ $(jq -c "[.[] | select(.name == \"targets\") | .state]" <<< $(data)) == "[\"unknown\"]" ]]'

print "== cloud sessions"
# A cloud session's folder holds its clones and nothing is registered: a fresh HOME, CLAUDE_CODE_REMOTE=true as the platform sets it.
CH=$T/cloud-home CS=$T/cloud-session
rm -rf $CH $CS && mkdir -p $CH $CS/api $CS/quotes $CS/web
cp -R $S $CS/Sample.Stack && rm -rf $CS/Sample.Stack/.git $CS/Sample.Stack/secrets.jsonc $CS/Sample.Stack/Sample.Stack.AppHost/appsettings.Workspace.json
jq '.root = ".." | .cloud = {targets: {quotes: "dev"}, skip: ["web"], tools: ["jq", "echo extra"]}' $FIX/stack.jsonc > $CS/Sample.Stack/stack.jsonc
grep -v '^//' $FIX/services.jsonc | jq '.services.api.uses = {quotes: {}}' > $CS/Sample.Stack/services.jsonc
CW=$CH/.stackfork/cloud/sample.stack
# CS as cwd, the cloud environment's variables, and HOME=$CH; X adds more.
ch() {
  ( cd ${CC:-$CS} && exec env -i HOME=$CH PATH=$TPATH USER=$USER TMPDIR=$TMPDIR LANG=en_US.UTF-8 STACKFORK_TEST_LOG=$LOG STACKFORK_TEST_CTL=$CTL \
      CLAUDE_CODE_REMOTE=true CLAUDE_CODE_REMOTE_ENVIRONMENT_TYPE=cloud_default CLAUDE_CODE_REMOTE_SESSION_ID=session_test "${X[@]}" $BIN "$@" ) >$LOG/.out 2>$LOG/.err
  RC=$?
  OUT=$(<$LOG/.out) ERR=$(<$LOG/.err)
  X=() CC=
}
CLOUD_NAME=cloud-$(print -n session_test | shasum -a 256 | cut -c1-8)
ch --version --json
t "cloud: --version --json shows mode cloud from CLAUDE_CODE_REMOTE" '[[ $(jq -c "[.mode, .modeSource]" <<< $(data)) == "[\"cloud\",\"CLAUDE_CODE_REMOTE\"]" ]]'
( cd $CS && env -i HOME=$CH PATH=$TPATH CLAUDE_CODE_REMOTE=true $BIN --version --json ) >$LOG/.out 2>&1
OUT=$(<$LOG/.out)
t "cloud: CLAUDE_CODE_REMOTE=true without a cloud environment type (Remote Control on a machine) stays local" '[[ $(jq -c "[.mode, .modeSource]" <<< $(data)) == "[\"local\",\"default\"]" ]]'
X=(STACKFORK_MODE=local) ch --version --json
t "cloud: STACKFORK_MODE=local wins" '[[ $(jq -c "[.mode, .modeSource]" <<< $(data)) == "[\"local\",\"STACKFORK_MODE\"]" ]]'
for c in "new 101-x" "rm 101-x" "gc" "open" "sessions" "heal" "ui" "ls --follow" "doctor --follow" "config secret x"; do
  ch ${=c} --json
  t "cloud: $c is refused with code cloud" '[[ $RC == 1 ]] && ev ".type == \"error\" and .code == \"cloud\""'
done
ch modules --json
t "cloud: ports and sessions are off for the cloud session" '[[ $(jq -c "[.[] | select(.name == \"ports\" or .name == \"sessions\") | [.on, .source]]" <<< $(data)) == "[[false,\"cloud\"],[false,\"cloud\"]]" ]]'
ch targets --json
t "cloud: the stack is found from the session folder with no registration; cloud.targets is the default" \
  '[[ $RC == 0 ]] && [[ $(jq -r ".uses[] | select(.service == \"api\" and .dep == \"quotes\") | .default" <<< $(data)) == dev ]] && [[ ! -f $CH/.stackfork/config.json || $(jq -c ".stacks // {}" $CH/.stackfork/config.json) == "{}" ]]'
X=(Services__api__uses__quotes__default=local) ch targets --json
t "cloud: a Services__ variable wins over cloud.targets" '[[ $(jq -r ".uses[] | select(.service == \"api\" and .dep == \"quotes\") | .default" <<< $(data)) == local ]]'
# A name with "-" (Secrets__quotes-dev) passes bash but not sh, which runs sfk here: these tests use names without one.
X=(Secrets__QuotesKey=k1 ConnectionStrings__Db=c1) ch cloud env --json
t "cloud: cloud env lists the variables, names only" '[[ $(jq -c "[.variables[].name] | sort" <<< $(data)) == "[\"ConnectionStrings__Db\",\"Secrets__QuotesKey\"]" ]] && ! has "k1"'
X=(CLAUDECODE=1) ch cloud env --reveal --json
t "cloud: cloud env --reveal is human-only" '[[ $RC == 1 ]] && ev ".code == \"human-only\""'
ch cloud script
t "cloud: cloud script installs .NET, Aspire, sfk and cloud.tools" 'has "dotnet-install.sh --channel 11.0" && has "Aspire.Cli" && has "npm install -g stackfork@" && has "apt-get install -y -qq jq" && has "^echo extra$"'
ch up 101-x --json
t "cloud: up refuses a workspace id" '[[ $RC == 1 ]] && ev ".code == \"cloud\""'
rm -f $LOG/workspace-env.log
ch up --dry-run --json
t "cloud: up --dry-run names the session and the skipped services" 'ev ".type == \"result\" and (.data.effects | any(.step == \"cloud\" and .name == \"$CLOUD_NAME\" and .skipped == [\"web\"]))"'
ch up --json
t "cloud: up starts main with no secrets.jsonc, a Contract 4 file out of the clone and http allowed" \
  '[[ $RC == 0 ]] && [[ $(jq -c ".Workspace | [.Contract, .Name, .Ports, .Mode, .ReposRoot]" $CW/appsettings.Workspace.json) == "[4,\"$CLOUD_NAME\",\"usual\",\"cloud\",\"$CS\"]" ]] && [[ $(lastlog workspace-env) == "$CW/appsettings.Workspace.json|true" ]] && [[ ! -e $CS/Sample.Stack/Sample.Stack.AppHost/appsettings.Workspace.json ]]'
print quotes=local > $CW/hooks.done
rm -f $LOG/hooks.log
ch down --keep --json
t "cloud: down --keep leaves the rm hooks" '[[ $RC == 0 ]] && [[ ! -s $LOG/hooks.log ]] && [[ -f $CW/hooks.done ]]'
ch down --json
t "cloud: down runs the rm of the hooks that ran, under the session name, then forgets them" \
  '[[ $RC == 0 ]] && grep -q "^rm|$CLOUD_NAME|$CS|" $LOG/hooks.log && [[ ! -f $CW/hooks.done ]]'
mv $CS/web $CS/web-renamed
ch up --json
t "cloud: up with a repo not cloned fails with missing-repos" '[[ $RC == 1 ]] && ev ".code == \"missing-repos\" and (.message | test(\"web\"))"'
jq '.repos[2].remote = "acme/web-renamed"' $CS/Sample.Stack/stack.jsonc > $TMP/cs.json && cp $TMP/cs.json $CS/Sample.Stack/stack.jsonc
ch up --dry-run --json
t "cloud: a repo with remote counts as cloned when the remote's clone is there" 'ev ".type == \"result\" and (.data.effects | any(.step == \"cloud\" and .missing == []))"'
ch down
ch up
t "cloud: up links the clone under the folder name" '[[ -L $CS/web && ${$(readlink $CS/web)} == $CS/web-renamed ]]'
ch down
ch doctor --only stack,net --json
t "cloud: doctor has a mode row, no secrets.jsonc failure, no port rows" \
  'jq -e "(.checks | any(.name == \"mode\" and .status == \"ok\")) and (.checks | all(.name != \"local-settings\" and .name != \"main-ports\" and .name != \"port-pool\"))" <<< $(data) >/dev/null'
mkdir -p $CS/Other.Stack && print '{ "name": "Other" }' > $CS/Other.Stack/stack.jsonc
ch targets --json
t "cloud: two stacks in the session folder need STACKFORK_STACK" '[[ $RC == 1 ]] && ev ".code == \"no-stack\" and (.message | test(\"STACKFORK_STACK\"))"'
X=(STACKFORK_STACK=$CS/Sample.Stack) ch targets --json
t "cloud: STACKFORK_STACK picks one by folder" '[[ $RC == 0 ]]'
CC=$CS/Sample.Stack/Sample.Stack.AppHost ch targets --json
t "cloud: inside a stack folder that stack is the one" '[[ $RC == 0 ]]'
rm -rf $CS/Other.Stack
for h in require-branch block-main-checkout; do
  print -r -- "{\"cwd\":\"$CS\",\"tool_name\":\"Edit\",\"tool_input\":{\"file_path\":\"$CS/api/x.cs\"}}" \
    | env -i HOME=$CH PATH=$TPATH CLAUDE_CODE_REMOTE=true CLAUDE_CODE_REMOTE_ENVIRONMENT_TYPE=cloud_default $BIN hook $h >$LOG/.out 2>$LOG/.err
  RC=$? OUT=$(<$LOG/.out)
  t "cloud: hook $h does nothing in a cloud session" '[[ $RC == 0 && -z $OUT ]]'
done
print -r -- "{\"cwd\":\"$CS\"}" | env -i HOME=$CH PATH=$TPATH CLAUDE_CODE_REMOTE=true CLAUDE_CODE_REMOTE_ENVIRONMENT_TYPE=cloud_default CLAUDE_CODE_REMOTE_SESSION_ID=session_test STACKFORK_TEST_CTL=$CTL STACKFORK_TEST_LOG=$LOG $BIN hook session-start >$LOG/.out 2>$LOG/.err
OUT=$(<$LOG/.out)
t "cloud: session-start names the stack, the cloud name and sfk up" 'has "stackfork stack sample.stack" && has "$CLOUD_NAME" && has "stackfork up"'
kill $HTTP_PID $RESP_PID 2>/dev/null

t "the real ~/.stackfork was never changed" '[[ $(home_sig) == $REAL_HOME_SIG ]]'
t "the real ~/.zprofile is unchanged" '[[ $(shasum $REAL_HOME/.zprofile 2>/dev/null) == $ZPROFILE_SHA ]]'

print
print "$PASSN passed, ${#FAILED} failed"
(( ${#FAILED} == 0 )) || { print -l -- "failed:" "${FAILED[@]/#/  }"; exit 1 }
