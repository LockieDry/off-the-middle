#!/bin/zsh
# Keeps a second copy of the Pi's nightly backups on this Mac, and says so if they stop.
# Run by ~/Library/LaunchAgents/io.github.lockiedry.stickywicket.backups.plist
setopt null_glob
umask 077
to="$HOME/Sticky Wicket backups"
mkdir -p "$to"
/usr/bin/rsync -a -e 'ssh -o BatchMode=yes -o ConnectTimeout=15' --exclude '*.part' "${1:-buspi.local:off-the-middle-backups/nightly/}" "$to/" || echo "$(date): could not reach the Pi"
copies=("$to"/20*.json.gz)
trouble=""
if [[ -e "$to/WARNING.txt" ]]; then
  trouble="A lot of players or matches disappeared from the game's database. See WARNING.txt in Sticky Wicket backups."
elif (( ! $#copies )) || [[ "${${copies[-1]:t}[1,10]}" < "$(date -v-3d +%F)" ]]; then
  trouble="No new Sticky Wicket backup has reached this Mac for three days. Is the Pi on?"
else
  for f in $copies; do [[ "${${f:t}[1,10]}" < "$(date -v-30d +%F)" ]] && rm -- "$f"; done
fi
if [[ -n "$trouble" && "$(cat "$to/.told" 2>/dev/null)" != "$(date +%F)" ]]; then
  date +%F > "$to/.told"
  echo "$(date): $trouble"
  [[ -n "$QUIET" ]] || /usr/bin/osascript -e "display dialog \"$trouble\" with title \"Sticky Wicket\" buttons {\"OK\"} default button 1 with icon caution giving up after 3600" > /dev/null
fi
exit 0
