#!/bin/sh
# Removing the package also removes what the app downloaded for each person on this computer: speech models, AI models
# with their engine, and recordings it was still working on. Not when a new version replaces the old one ("upgrade").
set -e
case "$1" in
  remove | purge)
    getent passwd | cut -d: -f6 | sort -u | while read -r home; do
      data="$home/.local/share/com.yourwingmanai.debrief"
      # Never through a link: this runs as root.
      if [ -n "$home" ] && [ -d "$data" ] && [ ! -L "$data" ]; then
        rm -rf -- "$data/models" "$data/ai" "$data/jobs"
      fi
    done
    ;;
esac
