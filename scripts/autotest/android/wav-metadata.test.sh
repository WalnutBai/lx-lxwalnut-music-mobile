#!/usr/bin/env bash
# Test the installed native writer against the exact dependency's WAV parser on the JDK.
set -euo pipefail
root=$(cd "$(dirname "$0")/../../.." && pwd)
dep=${1:-"$root/node_modules/react-native-local-media-metadata"}
dep=$(cd "$dep" && pwd)
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
mkdir -p "$work/node_modules/react-native-local-media-metadata/android/src/main/java/com/localmediametadata"
mkdir -p "$work/scripts"
cp "$root/scripts/apply-local-media-metadata-patch.js" "$work/scripts/"
node "$work/scripts/apply-local-media-metadata-patch.js" >/dev/null
native="$work/node_modules/react-native-local-media-metadata/android/src/main/java/com/localmediametadata/Metadata.java"
# Keep only the pure file-writing overload. React Native's Android bridge is not needed.
python3 - "$native" "$work" <<'PY'
import pathlib, sys, wave
java = pathlib.Path(sys.argv[1]).read_text()
work = pathlib.Path(sys.argv[2])
start = java.index("  static public void writeAllMetadata(File file,")
end = java.index("  static public void writeAllMetadata(ReactApplicationContext", start)
method = java[start:end]
assert method.count("audioFile.commit()") == 1
(work / "WavMetadata.java").write_text('''
import java.io.File;
import org.jaudiotagger.audio.*;
import org.jaudiotagger.tag.*;
import org.jaudiotagger.tag.images.*;
public class WavMetadata {
  static class Bundle extends java.util.HashMap<String,String> {
    String getString(String key) { return get(key); }
  }
''' + method + '''
  public static void main(String[] args) throws Exception {
    java.util.logging.LogManager.getLogManager().reset();
    File file = new File(args[0]);
    File cover = new File(args[1]);
    javax.imageio.ImageIO.write(
      new java.awt.image.BufferedImage(32, 32, java.awt.image.BufferedImage.TYPE_INT_RGB),
      "png", cover
    );
    Bundle tags = new Bundle();
    tags.put("name", "Title");
    tags.put("singer", "Artist");
    tags.put("albumName", "Album");
    writeAllMetadata(file, tags, cover.getPath(), "Lyrics");
    assertAllFields(file);
    writeAllMetadata(file, new Bundle(), cover.getPath(), "");
    assertAllFields(file);
    System.out.println("WavMetadata: 2 cases passed");
  }

  static void assertAllFields(File file) throws Exception {
    Tag tag = AudioFileIO.read(file).getTagOrCreateDefault();
    if (!"Title".equals(tag.getFirst(FieldKey.TITLE))
        || !"Artist".equals(tag.getFirst(FieldKey.ARTIST))
        || !"Album".equals(tag.getFirst(FieldKey.ALBUM))
        || !"Lyrics".equals(tag.getFirst(FieldKey.LYRICS))
        || tag.getArtworkList().size() != 1) {
      throw new AssertionError("Bundled tag, artist, album, lyric and artwork fields did not survive");
    }
  }
}
''')
with wave.open(str(work / "plain.wav"), "wb") as wav:
    wav.setparams((1, 2, 44100, 4410, "NONE", "not compressed"))
    wav.writeframes(bytes(8820))
PY
find "$dep/android/src/main/java/org/jaudiotagger" -name '*.java' > "$work/sources"
java -m jdk.compiler/com.sun.tools.javac.Main -nowarn -d "$work/classes" @"$work/sources" "$work/WavMetadata.java"
java -cp "$work/classes" WavMetadata "$work/plain.wav" "$work/cover.png"
