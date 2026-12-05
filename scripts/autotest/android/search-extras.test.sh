#!/usr/bin/env bash
# Compile the actual Java callback adapter in isolation; no Android service or player starts.
set -euo pipefail
root=$(cd "$(dirname "$0")/../../.." && pwd)
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
pkg="$work/com/guichaguri/trackplayer/service"
mkdir -p "$work/android/os" "$work/androidx/media3/common/util" "$pkg/metadata"
cat > "$work/android/os/Bundle.java" <<'JAVA'
package android.os;
public final class Bundle {
    public static final Bundle EMPTY = new Bundle();
}
JAVA
cat > "$work/androidx/media3/common/util/UnstableApi.java" <<'JAVA'
package androidx.media3.common.util;
public @interface UnstableApi {}
JAVA
for type in MusicService MusicManager; do
    printf 'package com.guichaguri.trackplayer.service;\npublic class %s {}\n' "$type" > "$pkg/$type.java"
done
cat > "$pkg/metadata/ButtonEvents.java" <<'JAVA'
package com.guichaguri.trackplayer.service.metadata;

import android.os.Bundle;
import com.guichaguri.trackplayer.service.MusicManager;
import com.guichaguri.trackplayer.service.MusicService;

class ButtonEvents {
    String receivedQuery;
    Bundle receivedExtras;

    ButtonEvents(MusicService service, MusicManager manager) {}

    public void onPlayFromSearch(String query, Bundle extras) {
        receivedQuery = query;
        receivedExtras = extras;
    }
}
JAVA
cat > "$pkg/metadata/SearchExtrasTest.java" <<'JAVA'
package com.guichaguri.trackplayer.service.metadata;

import android.os.Bundle;

public class SearchExtrasTest {
    public static void main(String[] args) {
        SearchSafeButtonEvents callback = new SearchSafeButtonEvents(null, null);
        callback.onPlayFromSearch("track", null);
        if (!"track".equals(callback.receivedQuery) || callback.receivedExtras != Bundle.EMPTY) {
            throw new AssertionError("Omitted extras must become an empty bundle without dropping the query");
        }

        Bundle supplied = new Bundle();
        callback.onPlayFromSearch("artist", supplied);
        if (!"artist".equals(callback.receivedQuery) || callback.receivedExtras != supplied) {
            throw new AssertionError("Supplied extras must be forwarded unchanged");
        }
        System.out.println("SearchExtrasTest: 2 cases passed");
    }
}
JAVA
source_dir="$root/scripts/rntp-eq/android/src/main/java/com/guichaguri/trackplayer/service/metadata"
if ! grep -Fq 'session.setCallback(new SearchSafeButtonEvents(service, manager)' "$source_dir/MetadataManager.java"; then
    echo "The tested callback adapter is not registered" >&2
    exit 1
fi
java -m jdk.compiler/com.sun.tools.javac.Main -d "$work/classes" \
    "$source_dir/SearchSafeButtonEvents.java" "$work"/android/os/*.java \
    "$work"/androidx/media3/common/util/*.java "$pkg"/*.java "$pkg"/metadata/*.java
java -cp "$work/classes" com.guichaguri.trackplayer.service.metadata.SearchExtrasTest
