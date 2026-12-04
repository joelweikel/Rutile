#!/bin/bash
# Double-click in Finder after granting execute permission once (see README).
cd -- "$(dirname -- "$0")" || exit 1

fail() {
    printf '\n%s\n' "$1"
    read -r -p "Press Return to close... "
    exit 1
}

python_supported() {
    "$1" -c 'import sys; sys.exit(sys.version_info[:2] < (3, 12))' >/dev/null 2>&1
}

if [ ! -x .venv/bin/python ]; then
    # Finder may start the launcher without Homebrew's bin directories on PATH.
    export PATH="$PATH:/opt/homebrew/bin:/usr/local/bin"
    python_command=
    for candidate in python3 python python3.12; do
        if python_supported "$candidate"; then
            python_command="$candidate"
            break
        fi
    done
    [ -n "$python_command" ] || fail "Install Python 3.12 or newer and make it available as python3 or python."
    printf "Creating Rutile's Python environment with %s...\n" "$("$python_command" --version)"
    "$python_command" -m venv .venv || fail "Could not create Rutile's Python environment. Check the error above."
fi

python_supported .venv/bin/python || \
    fail "Rutile needs Python 3.12 or newer. Rename the existing .venv folder and launch Rutile again."

if ! .venv/bin/python -c 'import rutile3, uvicorn, mcp' >/dev/null 2>&1; then
    printf "Installing Rutile's dependencies. This can take a few minutes...\n"
    .venv/bin/python -m pip install -e . || fail "Dependency installation failed. Check the error above."
fi

.venv/bin/python scripts/run_app.py --open "$@"
status=$?
if [ "$status" -ne 0 ] && [ "$status" -ne 130 ]; then
    fail "Rutile could not start. Check the error above."
fi
