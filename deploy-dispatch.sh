#!/bin/bash
# Forced command dla klucza SSH CI (authorized_keys na kontenerze fitdrift:
# command="/home/daniel/apps/fitdrift/deploy-dispatch.sh"). Klient przesyła
# compose.yaml po stdin — zapisujemy do STAŁEJ ścieżki (nigdy nie ze zmiennej
# klienta), potem pull + up. Dzięki temu to, co biegnie na hoście, nigdy nie
# odjeżdża od tego, co jest w gicie.
set -euo pipefail
cd /home/daniel/apps/fitdrift

case "${SSH_ORIGINAL_COMMAND:-}" in
    deploy)
        tmp="$(mktemp compose.yaml.XXXXXX)"
        cat > "$tmp"
        if [ ! -s "$tmp" ]; then
            rm -f "$tmp"
            echo "Refused: empty compose.yaml received over stdin" >&2
            exit 1
        fi
        mv "$tmp" compose.yaml
        docker compose pull fitdrift
        docker compose up -d fitdrift
        ;;
    *)
        echo "Refused: unrecognized command '${SSH_ORIGINAL_COMMAND:-<empty>}'" >&2
        exit 1
        ;;
esac
