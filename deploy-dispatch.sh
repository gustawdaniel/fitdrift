#!/bin/bash
# Forced command dla klucza SSH CI (authorized_keys na hoście docelowym:
# command="/root/fit.gustawdaniel.com/deploy-dispatch.sh"). Klient przesyła
# compose.yml po stdin — zapisujemy do STAŁEJ ścieżki (nigdy nie ze zmiennej
# klienta), potem pull + up. Dzięki temu to, co biegnie na hoście, nigdy nie
# odjeżdża od tego, co jest w gicie. Obraz powstaje wyłącznie w CI.
set -euo pipefail
cd /root/fit.gustawdaniel.com

health() {
    for _ in $(seq 1 30); do
        if curl -fsS -o /dev/null --max-time 3 http://127.0.0.1:3000/; then
            echo "fitdrift: healthy on 127.0.0.1:3000"
            return 0
        fi
        sleep 2
    done
    echo "fitdrift: NOT healthy after 60s — sprawdź 'docker logs fitdrift'" >&2
    docker logs --tail 40 fitdrift >&2 || true
    return 1
}

case "${SSH_ORIGINAL_COMMAND:-}" in
    deploy)
        tmp="$(mktemp compose.yml.XXXXXX)"
        cat > "$tmp"
        if [ ! -s "$tmp" ]; then
            rm -f "$tmp"
            echo "Refused: empty compose.yml received over stdin" >&2
            exit 1
        fi
        mv "$tmp" compose.yml
        docker compose pull fitdrift
        docker compose up -d fitdrift
        health
        ;;
    *)
        echo "Refused: unrecognized command '${SSH_ORIGINAL_COMMAND:-<empty>}'" >&2
        exit 1
        ;;
esac
