package io.github.galgame.savedatasync;

import android.content.Context;
import android.os.Environment;
import android.util.Log;
import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.LinkOption;
import java.nio.file.Path;
import java.nio.file.StandardCopyOption;
import java.util.UUID;

/**
 * 外部应用专属目录下的全局 `.gssignore` 普通文件存储。
 *
 * <p>外部存储不可用、目标为目录、文件超过 {@link #MAX_BYTES} 或读取失败时记录警告并返回空规则。
 */
final class GssIgnoreStore {

  static final String FILE_NAME = ".gssignore";
  static final int MAX_BYTES = 64 * 1024;
  static final String DEFAULT_CONTENT = ".nomedia\n";
  private static final String TAG = "GssIgnoreStore";

  interface Location {
    File directory();

    boolean isMounted(File directory);
  }

  static final class State {

    final String content;
    final String warning;

    State(String content, String warning) {
      this.content = content;
      this.warning = warning;
    }
  }

  private final Location location;

  GssIgnoreStore(Context context) {
    this(defaultLocation(context.getApplicationContext()));
  }

  GssIgnoreStore(Location location) {
    this.location = location;
  }

  private static Location defaultLocation(Context application) {
    return new Location() {
      @Override
      public File directory() {
        return application.getExternalFilesDir(null);
      }

      @Override
      public boolean isMounted(File directory) {
        return Environment.MEDIA_MOUNTED.equals(Environment.getExternalStorageState(directory));
      }
    };
  }

  private static void warn(String message, Throwable cause) {
    try {
      if (cause == null) {
        Log.w(TAG, message);
      } else {
        Log.w(TAG, message, cause);
      }
    } catch (RuntimeException ignored) {
      // 纯 JVM 单元测试里 android.util.Log 是桩实现，日志写不出去时不能阻断读取退化。
    }
  }

  /** 仅在文件不存在且外部存储可用时按 {@link #DEFAULT_CONTENT} 创建默认文件；写入失败时记录警告。 */
  synchronized void ensureDefault() {
    File directory = location.directory();
    if (directory == null || !location.isMounted(directory)) {
      return;
    }
    Path path = new File(directory, FILE_NAME).toPath();
    if (Files.exists(path, LinkOption.NOFOLLOW_LINKS)) {
      return;
    }
    try {
      Files.createDirectories(directory.toPath());
      File temporary = new File(directory, FILE_NAME + "." + UUID.randomUUID() + ".tmp");
      try (FileOutputStream out = new FileOutputStream(temporary)) {
        out.write(DEFAULT_CONTENT.getBytes(StandardCharsets.UTF_8));
        out.getFD().sync();
      }
      if (!Files.exists(path, LinkOption.NOFOLLOW_LINKS)) {
        Files.move(temporary.toPath(), path);
      } else {
        Files.deleteIfExists(temporary.toPath());
      }
    } catch (Exception cause) {
      warn("Failed to initialize default .gssignore file", cause);
    }
  }

  /** 读取当前全局 `.gssignore` 文本与非阻断警告。 */
  synchronized State readState() {
    File directory = location.directory();
    if (directory == null || !location.isMounted(directory)) {
      warn("External app storage is unavailable; skipping .gssignore rules.", null);
      return new State("", "unreadable");
    }
    File file = new File(directory, FILE_NAME);
    Path path = file.toPath();
    if (!Files.exists(path, LinkOption.NOFOLLOW_LINKS)) {
      return new State("", null);
    }
    if (Files.isDirectory(path, LinkOption.NOFOLLOW_LINKS)) {
      warn("Global .gssignore path is a directory; skipping rules.", null);
      return new State("", "is-directory");
    }
    if (!Files.isRegularFile(path, LinkOption.NOFOLLOW_LINKS)) {
      warn("Global .gssignore path is not a regular file; skipping rules.", null);
      return new State("", "unreadable");
    }
    if (file.length() > MAX_BYTES) {
      warn("Global .gssignore file exceeds size limit; skipping rules.", null);
      return new State("", "too-large");
    }
    try (FileInputStream input = new FileInputStream(file)) {
      ByteArrayOutputStream buffer = new ByteArrayOutputStream();
      byte[] chunk = new byte[4096];
      int total = 0;
      int read;
      while ((read = input.read(chunk)) != -1) {
        total += read;
        if (total > MAX_BYTES) {
          warn("Global .gssignore file exceeds size limit; skipping rules.", null);
          return new State("", "too-large");
        }
        buffer.write(chunk, 0, read);
      }
      return new State(GssIgnoreRules.decodeUtf8Lossy(buffer.toByteArray()), null);
    } catch (IOException cause) {
      warn("Failed to read global .gssignore file; skipping rules.", cause);
      return new State("", "unreadable");
    }
  }

  /** 加载并编译当前 `.gssignore` 规则；读取出现警告或内容为空时返回 {@link GssIgnoreRules#EMPTY}。 */
  GssIgnoreRules loadRules() {
    State state = readState();
    if (state.warning != null || state.content.isEmpty()) {
      return GssIgnoreRules.EMPTY;
    }
    return GssIgnoreRules.parse(state.content);
  }

  /**
   * 原子保存全局 `.gssignore` 文本。
   *
   * <p>{@code content} 为 {@code null}、UTF-8 编码超过 {@link #MAX_BYTES}、外部存储不可用或目标已不是普通文件时抛出
   * {@link ArchiveFailure}。
   */
  synchronized State save(String content) throws Exception {
    if (content == null) {
      throw new ArchiveFailure("invalid-request", "The .gssignore content is invalid.");
    }
    byte[] bytes = content.getBytes(StandardCharsets.UTF_8);
    if (bytes.length > MAX_BYTES) {
      throw new ArchiveFailure(
        "resource-limit",
        "The .gssignore content exceeds the maximum allowed size."
      );
    }
    File directory = location.directory();
    if (directory == null || !location.isMounted(directory)) {
      throw new ArchiveFailure(
        "io-failure",
        "External app storage is unavailable for saving .gssignore."
      );
    }
    File target = new File(directory, FILE_NAME);
    Path targetPath = target.toPath();
    if (
      Files.exists(targetPath, LinkOption.NOFOLLOW_LINKS) &&
      !Files.isRegularFile(targetPath, LinkOption.NOFOLLOW_LINKS)
    ) {
      throw new ArchiveFailure(
        "io-failure",
        "The global .gssignore path is occupied by a directory or non-regular entry."
      );
    }
    Files.createDirectories(directory.toPath());
    File temporary = new File(directory, FILE_NAME + "." + UUID.randomUUID() + ".tmp");
    try {
      try (FileOutputStream out = new FileOutputStream(temporary)) {
        out.write(bytes);
        out.getFD().sync();
      }
      Files.move(temporary.toPath(), targetPath, StandardCopyOption.REPLACE_EXISTING);
      return new State(content, null);
    } catch (Exception cause) {
      try {
        Files.deleteIfExists(temporary.toPath());
      } catch (IOException ignored) {
        // 主错误已经保留，临时文件清理失败不覆盖保存失败原因。
      }
      if (cause instanceof ArchiveFailure) {
        throw cause;
      }
      throw new ArchiveFailure("io-failure", "Could not save the .gssignore file.", false, cause);
    }
  }
}
