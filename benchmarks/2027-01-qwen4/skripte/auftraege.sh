# auftraege.sh 27b|qwen4 NR NR : zwei offene Aufträge zugleich wie in der Firma, der Umsetzer ohne und der Prüfer mit Denken.
# Danach laufen die verdeckten Tests in einer Kopie. Alles landet in ./laeufe.
m=$1; a=$2; b=$3; cd "$(dirname "$0")"; W=$(pwd -W); MAIN="$(cd ../../../proletariallm && pwd -W)/src/main.ts"; mkdir -p laeufe/home/.proletaria laeufe/pruef
[ "$m" = qwen4 ] && ctx=65536 || ctx=32768
bash server.sh $m > laeufe/server-$m.log 2>&1 & p=$!
echo '{"provider":"openai-compatible","baseUrl":"http://127.0.0.1:8099/v1","model":"'$m'","contextTokens":'$ctx',"reasoning":"off"}' > laeufe/home/.proletaria/settings.json
for i in $(seq 90); do curl -s localhost:8099/health | grep -q ok && break; sleep 1; done; s=$(date +%s); q=
for r in $a $b; do d=$m-$r; cp -r vorlage laeufe/$d; (cd laeufe/$d; git init -q; git config user.name Test; git config user.email test@example.invalid; bun install >/dev/null 2>&1; git add -A; git commit -qm Start
  USERPROFILE="$W/laeufe/home" timeout 1200 bun run "$MAIN" --trust --plan plan.md < /dev/null > ../$d.txt 2>&1
  echo "$d Ende $? nach $(( $(date +%s)-s )) s, Einwände: $(grep -c 'Prüfer beanstandet' ../$d.txt)") & q="$q $!"; done
wait $q; kill $p
for r in $a $b; do d=$m-$r; cp -r laeufe/$d laeufe/pruef/; cp abnahme.test.ts laeufe/pruef/$d/; (cd laeufe/pruef/$d; echo "Abnahme $d: $(bun test ./abnahme.test.ts 2>&1 | grep -E '^\(fail\)|^ *[0-9]+ (pass|fail)' | tr '\n' ' ')"); done
