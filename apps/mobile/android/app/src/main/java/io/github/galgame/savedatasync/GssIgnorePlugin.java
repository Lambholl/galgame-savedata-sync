package io.github.galgame.savedatasync;

import static io.github.galgame.savedatasync.TransferJson.bytes;
import static io.github.galgame.savedatasync.TransferJson.object;
import static io.github.galgame.savedatasync.TransferJson.parse;
import static io.github.galgame.savedatasync.TransferSchema.shape;
import static io.github.galgame.savedatasync.TransferSchema.string;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.nio.charset.StandardCharsets;
import java.util.Map;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

/** 全局 `.gssignore` 读写插件：读写外部应用专属目录下的 `.gssignore` 普通文件。 */
@CapacitorPlugin(name = "GssIgnore")
public class GssIgnorePlugin extends Plugin {

  private final ExecutorService worker = Executors.newSingleThreadExecutor();
  private volatile boolean isDestroyed;

  private interface Work {
    GssIgnoreStore.State run(GssIgnoreStore store) throws Exception;
  }

  private void submit(PluginCall call, Work work) {
    try {
      worker.execute(() -> {
        try {
          if (isDestroyed) {
            throw BackupFiles.failure("unsupported-operation");
          }
          GssIgnoreStore.State state = work.run(DirectoryRuntime.gssIgnore(getContext()));
          Object value = object("content", state.content, "warning", state.warning);
          call.resolve(
            new JSObject(
              new String(bytes(object("status", "success", "value", value)), StandardCharsets.UTF_8)
            )
          );
        } catch (Exception cause) {
          String code =
            cause instanceof ArchiveFailure ? ((ArchiveFailure) cause).code : "io-failure";
          try {
            call.resolve(
              new JSObject(
                new String(
                  bytes(
                    object("status", "error", "error", BackupStore.error(BackupFiles.failure(code)))
                  ),
                  StandardCharsets.UTF_8
                )
              )
            );
          } catch (Exception invalid) {
            call.resolve(
              new DirectoryFailure(
                "internal-error",
                "The .gssignore response failed.",
                invalid
              ).result()
            );
          }
        }
      });
    } catch (java.util.concurrent.RejectedExecutionException cause) {
      call.resolve(
        new DirectoryFailure(
          "unsupported-operation",
          "The .gssignore bridge is closed.",
          cause
        ).result()
      );
    }
  }

  @PluginMethod
  public void read(PluginCall call) {
    submit(call, GssIgnoreStore::readState);
  }

  @PluginMethod
  public void save(PluginCall call) {
    submit(call, store -> {
      Map<String, Object> args = shape(
        parse(call.getData().toString().getBytes(StandardCharsets.UTF_8)),
        "content"
      );
      return store.save(string(args.get("content")));
    });
  }

  @Override
  protected void handleOnDestroy() {
    isDestroyed = true;
    worker.shutdownNow();
  }
}
