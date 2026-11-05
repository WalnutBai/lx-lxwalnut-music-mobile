const fs = require('fs')
const path = require('path')

const target = path.resolve(
  __dirname,
  '../node_modules/react-native-file-system/android/src/main/java/com/filesystem/FileSystemModule.java'
)

if (!fs.existsSync(target)) {
  console.log('[file-system-multi-patch] react-native-file-system not installed, skipped.')
  process.exit(0)
}

let code = fs.readFileSync(target, 'utf8')
if (code.includes('ClipData clipData = data.getClipData();')) {
  console.log('[file-system-multi-patch] already applied, skipped.')
  process.exit(0)
}

const original = `          else {
            if (data == null) promise.reject("-1", "data is null.");
            else {
              Uri uri = data.getData();
              if (uri == null) promise.reject("-1", "uri is null.");
              else {
                DocumentFile fileUri = DocumentFile.fromSingleUri(reactContext, uri);
                if (fileUri == null) promise.reject("-1", "file uri is null.");
                else {
                  WritableMap params = Utils.buildDocumentFile(fileUri);
                  Callable<Object> callable;
                  if (toPath == null) callable = new Callables.ReadFile(reactContext, fileUri.getUri().toString(), encoding);
                  else {
                    String path = toPath + "/" + fileUri.getName();
                    Log.d("FileSystem", "openDocument toPath: " + path);
                    callable = new Callables.Cp(reactContext, fileUri.getUri().toString(), path);
                    params.putString("data", path);
                  }
                  AsyncTask.TaskRunner taskRunner = new AsyncTask.TaskRunner();
                  try {
                    taskRunner.executeAsync(callable, (Object result) -> {
                      taskRunner.shutdown();
                      if (result instanceof Exception) {
                        promise.reject("-1", ((Exception) result).getMessage());
                      } else {
                        if (toPath == null) params.putString("data", (String) result);
                        promise.resolve(params);
                      }
                    });
                  } catch (Exception err) {
                    promise.reject("-1", err.getMessage());
                  }
                }
              }
            }
          }`

const patched = `          else {
            if (data == null) promise.reject("-1", "data is null.");
            else if (isMultiSelect) {
              ArrayList<Uri> uris = new ArrayList<>();
              ClipData clipData = data.getClipData();
              if (clipData != null) {
                for (int i = 0; i < clipData.getItemCount(); i++) {
                  uris.add(clipData.getItemAt(i).getUri());
                }
              } else if (data.getData() != null) {
                uris.add(data.getData());
              }
              if (uris.isEmpty()) promise.reject("-1", "uri is null.");
              else {
                Callable<Object> callable = () -> {
                  WritableArray files = Arguments.createArray();
                  for (Uri uri : uris) {
                    DocumentFile fileUri = DocumentFile.fromSingleUri(reactContext, uri);
                    if (fileUri == null) throw new Exception("file uri is null.");
                    WritableMap params = Utils.buildDocumentFile(fileUri);
                    if (toPath == null) {
                      params.putString("data", FileSystem.readFile(reactContext, uri.toString(), encoding));
                    } else {
                      String path = toPath + "/" + fileUri.getName();
                      FileSystem.cp(reactContext, uri.toString(), path);
                      params.putString("data", path);
                    }
                    files.pushMap(params);
                  }
                  return files;
                };
                AsyncTask.runTask(callable, promise);
              }
            } else {
              Uri uri = data.getData();
              if (uri == null) promise.reject("-1", "uri is null.");
              else {
                DocumentFile fileUri = DocumentFile.fromSingleUri(reactContext, uri);
                if (fileUri == null) promise.reject("-1", "file uri is null.");
                else {
                  WritableMap params = Utils.buildDocumentFile(fileUri);
                  Callable<Object> callable;
                  if (toPath == null) callable = new Callables.ReadFile(reactContext, fileUri.getUri().toString(), encoding);
                  else {
                    String path = toPath + "/" + fileUri.getName();
                    Log.d("FileSystem", "openDocument toPath: " + path);
                    callable = new Callables.Cp(reactContext, fileUri.getUri().toString(), path);
                    params.putString("data", path);
                  }
                  AsyncTask.TaskRunner taskRunner = new AsyncTask.TaskRunner();
                  try {
                    taskRunner.executeAsync(callable, (Object result) -> {
                      taskRunner.shutdown();
                      if (result instanceof Exception) {
                        promise.reject("-1", ((Exception) result).getMessage());
                      } else {
                        if (toPath == null) params.putString("data", (String) result);
                        promise.resolve(params);
                      }
                    });
                  } catch (Exception err) {
                    promise.reject("-1", err.getMessage());
                  }
                }
              }
            }
          }`

if (!code.includes(original)) {
  console.error('[file-system-multi-patch] expected openDocument callback not found.')
  process.exit(1)
}

code = code.replace(
  'import android.app.Activity;\n',
  'import android.app.Activity;\nimport android.content.ClipData;\n'
)
code = code.replace(original, patched)
fs.writeFileSync(target, code, 'utf8')
console.log('[file-system-multi-patch] android file picker multi-select result added.')
