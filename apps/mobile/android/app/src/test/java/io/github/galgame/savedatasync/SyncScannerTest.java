package io.github.galgame.savedatasync;

import static org.junit.Assert.assertEquals;

import java.io.File;
import java.io.FileOutputStream;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.stream.Collectors;
import org.junit.Rule;
import org.junit.Test;
import org.junit.rules.TemporaryFolder;

/** 校验 SyncScanner 扫描结果里的条目。 */
public class SyncScannerTest {

  private static final String ROOT = "root";

  @Rule
  public final TemporaryFolder tempFolder = new TemporaryFolder();

  @Test
  public void scanUsesGlobalGssIgnoreAndTreatsLocalGssIgnoreAsNormalFile() throws Exception {
    File external = tempFolder.newFolder("external");
    GssIgnoreStore store = new GssIgnoreStore(
      new GssIgnoreStore.Location() {
        @Override
        public File directory() {
          return external;
        }

        @Override
        public boolean isMounted(File directory) {
          return true;
        }
      }
    );
    store.ensureDefault();
    GssIgnoreStore.State current = store.readState();
    store.save(current.content + "logs/\n");

    Map<String, List<Object>> listings = new LinkedHashMap<>();
    listings.put(
      null,
      Arrays.asList(file("n1", null, ".nomedia"), directory("d1", "save"), directory("d2", "logs"))
    );
    listings.put(
      "d1",
      Arrays.asList(
        file("n2", "d1", ".nomedia"),
        file("g1", "d1", GssIgnoreStore.FILE_NAME),
        file("f1", "d1", "a.sav")
      )
    );
    listings.put("d2", Arrays.asList(file("f2", "d2", "debug.log")));
    try (SyncScanner scanner = new SyncScanner(source(listings), store)) {
      Map<String, Object> snapshot = scanner.snapshotNow(ROOT, new ArchiveControl());
      assertEquals(Arrays.asList("save", "save/.gssignore", "save/a.sav"), snapshotPaths(snapshot));
    }
  }

  @Test
  public void scanDoesNotBlockWhenGssIgnoreIsDirectoryOrHasInvalidUtf8() throws Exception {
    File external = tempFolder.newFolder("fault");
    GssIgnoreStore store = new GssIgnoreStore(
      new GssIgnoreStore.Location() {
        @Override
        public File directory() {
          return external;
        }

        @Override
        public boolean isMounted(File directory) {
          return true;
        }
      }
    );
    File ignoreDir = new File(external, GssIgnoreStore.FILE_NAME);
    ignoreDir.mkdirs();

    Map<String, List<Object>> listings = new LinkedHashMap<>();
    listings.put(null, Arrays.asList(file("f1", null, "a.sav")));
    try (SyncScanner scanner = new SyncScanner(source(listings), store)) {
      assertEquals("is-directory", store.readState().warning);
      assertEquals(
        Arrays.asList("a.sav"),
        snapshotPaths(scanner.snapshotNow(ROOT, new ArchiveControl()))
      );

      ignoreDir.delete();
      try (FileOutputStream out = new FileOutputStream(ignoreDir)) {
        out.write(new byte[] { (byte) 0xff, (byte) 0xfe, 0x0a, 'a', '.', 's', 'a', 'v', 0x0a });
      }
      assertEquals(Arrays.asList(), snapshotPaths(scanner.snapshotNow(ROOT, new ArchiveControl())));
    }
  }

  private static List<String> snapshotPaths(Map<String, Object> snapshot) {
    List<String> paths = new ArrayList<>();
    for (Object entry : (List<?>) snapshot.get("entries")) {
      List<?> path = (List<?>) ((Map<?, ?>) entry).get("path");
      paths.add(path.stream().map(String::valueOf).collect(Collectors.joining("/")));
    }
    return paths;
  }

  private static SyncScanner.Source source(Map<String, List<Object>> listings) {
    return new SyncScanner.Source() {
      @Override
      public String deviceId() {
        return "device";
      }

      @Override
      public List<Object> list(String rootId, String parentId, ArchiveControl control) {
        return listings.get(parentId);
      }

      @Override
      public ArchiveModel.Source file(String rootId, String entryId) {
        throw new AssertionError("Listed sizes make reading file contents unnecessary");
      }
    };
  }

  private static Map<String, Object> file(String entryId, String parentId, String name) {
    return entry(entryId, parentId, name, "file", 1L);
  }

  private static Map<String, Object> directory(String entryId, String name) {
    return entry(entryId, null, name, "directory", null);
  }

  private static Map<String, Object> entry(
    String entryId,
    String parentId,
    String name,
    String kind,
    Long sizeBytes
  ) {
    Map<String, Object> capabilities = new LinkedHashMap<>();
    for (String key : new String[] {
      "canRead",
      "canList",
      "canCreate",
      "canRename",
      "canDelete",
    }) {
      capabilities.put(key, "supported");
    }
    Map<String, Object> value = new LinkedHashMap<>();
    value.put("rootId", ROOT);
    value.put("entryId", entryId);
    value.put("parentId", parentId);
    value.put("name", name);
    value.put("kind", kind);
    value.put("sizeBytes", sizeBytes);
    value.put("modifiedAt", 1000L);
    value.put("capabilities", capabilities);
    return value;
  }
}
