package io.github.galgame.savedatasync;

import java.nio.ByteBuffer;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.Collections;
import java.util.List;
import java.util.regex.Pattern;
import java.util.regex.PatternSyntaxException;

/** 遵循 gitignore(5) 语法的区分大小写路径匹配器。 */
final class GssIgnoreRules {

  static final GssIgnoreRules EMPTY = new GssIgnoreRules(Collections.emptyList());

  private static final class Rule {

    final boolean isNegated;
    final boolean isDirOnly;
    final Pattern pattern;

    Rule(boolean isNegated, boolean isDirOnly, Pattern pattern) {
      this.isNegated = isNegated;
      this.isDirOnly = isDirOnly;
      this.pattern = pattern;
    }

    boolean matches(String relativePath, boolean isDirectory) {
      if (isDirOnly && !isDirectory) {
        return false;
      }
      return pattern.matcher(relativePath).matches();
    }
  }

  private final List<Rule> rules;

  private GssIgnoreRules(List<Rule> rules) {
    this.rules = rules;
  }

  /** 按容错 UTF-8 解码原始字节，将非法字节序列替换为 U+FFFD。 */
  static String decodeUtf8Lossy(byte[] bytes) {
    return StandardCharsets.UTF_8.decode(ByteBuffer.wrap(bytes)).toString();
  }

  /** 从文本内容解析并编译 `.gssignore` 规则集合。 */
  static GssIgnoreRules parse(String content) {
    if (content == null || content.isEmpty()) {
      return EMPTY;
    }
    List<Rule> parsed = new ArrayList<>();
    String[] lines = splitLines(content);
    for (int i = 0; i < lines.length; i++) {
      String line = lines[i];
      if (i == 0 && !line.isEmpty() && line.charAt(0) == '\uFEFF') {
        line = line.substring(1);
      }
      Rule rule = parseLine(line);
      if (rule != null) {
        parsed.add(rule);
      }
    }
    return parsed.isEmpty() ? EMPTY : new GssIgnoreRules(parsed);
  }

  private static String[] splitLines(String content) {
    List<String> lines = new ArrayList<>();
    int start = 0;
    int len = content.length();
    for (int i = 0; i < len; i++) {
      char ch = content.charAt(i);
      if (ch == '\r' || ch == '\n') {
        lines.add(content.substring(start, i));
        if (ch == '\r' && i + 1 < len && content.charAt(i + 1) == '\n') {
          i++;
        }
        start = i + 1;
      }
    }
    if (start < len) {
      lines.add(content.substring(start));
    }
    return lines.toArray(new String[0]);
  }

  private static Rule parseLine(String rawLine) {
    String line = stripTrailingUnescapedSpaces(rawLine);
    if (line.isEmpty() || line.charAt(0) == '#') {
      return null;
    }
    boolean isNegated = false;
    if (line.charAt(0) == '!') {
      isNegated = true;
      line = line.substring(1);
      if (line.isEmpty()) {
        return null;
      }
    }
    boolean isDirOnly = false;
    if (endsWithUnescapedSlash(line)) {
      isDirOnly = true;
      line = line.substring(0, line.length() - 1);
      if (line.isEmpty()) {
        return null;
      }
    }
    boolean isAnchored = hasUnescapedSlash(line);
    if (line.charAt(0) == '/') {
      line = line.substring(1);
      if (line.isEmpty()) {
        return null;
      }
    }
    Pattern compiled = compileGlob(line, isAnchored);
    if (compiled == null) {
      return null;
    }
    return new Rule(isNegated, isDirOnly, compiled);
  }

  private static String stripTrailingUnescapedSpaces(String line) {
    int end = line.length();
    while (end > 0 && line.charAt(end - 1) == ' ') {
      int backslashes = 0;
      for (int j = end - 2; j >= 0 && line.charAt(j) == '\\'; j--) {
        backslashes++;
      }
      if (backslashes % 2 == 1) {
        break;
      }
      end--;
    }
    return line.substring(0, end);
  }

  private static boolean endsWithUnescapedSlash(String line) {
    int len = line.length();
    if (len == 0 || line.charAt(len - 1) != '/') {
      return false;
    }
    int backslashes = 0;
    for (int j = len - 2; j >= 0 && line.charAt(j) == '\\'; j--) {
      backslashes++;
    }
    return backslashes % 2 == 0;
  }

  private static boolean hasUnescapedSlash(String line) {
    for (int i = 0; i < line.length(); i++) {
      char ch = line.charAt(i);
      if (ch == '\\') {
        i++;
      } else if (ch == '/') {
        return true;
      }
    }
    return false;
  }

  private static Pattern compileGlob(String pattern, boolean isAnchored) {
    StringBuilder regex = new StringBuilder();
    regex.append(isAnchored ? "^" : "(?:^|.*/)");
    int i = 0;
    int len = pattern.length();
    while (i < len) {
      if (i == 0 && pattern.startsWith("**/")) {
        regex.append("(?:.*/)?");
        i += 3;
        while (i < len && pattern.charAt(i) == '/') {
          i++;
        }
        continue;
      }
      if (pattern.startsWith("/**/", i)) {
        regex.append("/(?:.*/)?");
        i += 4;
        while (i < len && pattern.charAt(i) == '/') {
          i++;
        }
        continue;
      }
      if (i + 3 == len && pattern.startsWith("/**", i)) {
        regex.append("/.+");
        i += 3;
        continue;
      }
      if (i == 0 && len == 2 && pattern.equals("**")) {
        regex.append(".+");
        i += 2;
        continue;
      }
      char ch = pattern.charAt(i);
      if (ch == '\\') {
        if (i + 1 >= len) {
          return null;
        }
        char escaped = pattern.charAt(i + 1);
        regex.append(Pattern.quote(String.valueOf(escaped)));
        i += 2;
        continue;
      }
      if (ch == '*') {
        while (i + 1 < len && pattern.charAt(i + 1) == '*') {
          i++;
        }
        regex.append("[^/]*");
        i++;
        continue;
      }
      if (ch == '?') {
        regex.append("[^/]");
        i++;
        continue;
      }
      if (ch == '[') {
        int nextIdx = appendCharClass(pattern, i, regex);
        if (nextIdx < 0) {
          return null;
        }
        i = nextIdx;
        continue;
      }
      regex.append(Pattern.quote(String.valueOf(ch)));
      i++;
    }
    regex.append('$');
    try {
      return Pattern.compile(regex.toString());
    } catch (PatternSyntaxException ignored) {
      // 用户编辑的规则里偶有字符类等非法写法时跳过该行，其余规则照常生效。
      return null;
    }
  }

  private static int appendCharClass(String pattern, int start, StringBuilder regex) {
    int len = pattern.length();
    int i = start + 1;
    if (i >= len) {
      return -1;
    }
    StringBuilder inner = new StringBuilder();
    boolean isNegated = false;
    if (pattern.charAt(i) == '!' || pattern.charAt(i) == '^') {
      isNegated = true;
      i++;
    }
    if (i < len && pattern.charAt(i) == ']') {
      inner.append("\\]");
      i++;
    }
    boolean isClosed = false;
    while (i < len) {
      char ch = pattern.charAt(i);
      if (ch == ']') {
        isClosed = true;
        i++;
        break;
      }
      if (ch == '\\') {
        if (i + 1 >= len) {
          return -1;
        }
        char esc = pattern.charAt(i + 1);
        if (esc != '/') {
          inner.append('\\').append(esc);
        }
        i += 2;
        continue;
      }
      if (ch == '[' && i + 1 < len && pattern.charAt(i + 1) == ':') {
        int closePosix = pattern.indexOf(":]", i + 2);
        if (closePosix > 0) {
          String posixName = pattern.substring(i + 2, closePosix);
          String mapped = mapPosixClass(posixName);
          if (mapped != null) {
            inner.append(mapped);
            i = closePosix + 2;
            continue;
          }
        }
      }
      if (ch == '/') {
        i++;
        continue;
      }
      if (ch == '[' || ch == '&') {
        inner.append('\\').append(ch);
      } else {
        inner.append(ch);
      }
      i++;
    }
    if (!isClosed || inner.length() == 0) {
      return -1;
    }
    regex.append("(?!/)");
    regex.append('[');
    if (isNegated) {
      regex.append('^');
    }
    regex.append(inner);
    regex.append(']');
    return i;
  }

  private static String mapPosixClass(String name) {
    switch (name) {
      case "alnum":
        return "\\p{Alnum}";
      case "alpha":
        return "\\p{Alpha}";
      case "ascii":
        return "\\p{ASCII}";
      case "blank":
        return "\\p{Blank}";
      case "cntrl":
        return "\\p{Cntrl}";
      case "digit":
        return "\\p{Digit}";
      case "graph":
        return "\\p{Graph}";
      case "lower":
        return "\\p{Lower}";
      case "print":
        return "\\p{Print}";
      case "punct":
        return "\\p{Punct}";
      case "space":
        return "\\p{Space}";
      case "upper":
        return "\\p{Upper}";
      case "word":
        return "\\p{Alpha}\\p{Digit}_";
      case "xdigit":
        return "\\p{XDigit}";
      default:
        return null;
    }
  }

  /** 判断相对于存档根目录的路径条目是否应被排除；父目录已被排除时子项保持排除。 */
  boolean isIgnored(List<String> pathSegments, boolean isDirectory) {
    if (rules.isEmpty() || pathSegments.isEmpty()) {
      return false;
    }
    StringBuilder prefix = new StringBuilder();
    int count = pathSegments.size();
    for (int i = 0; i < count; i++) {
      if (i > 0) {
        prefix.append('/');
      }
      prefix.append(pathSegments.get(i));
      boolean isSegDir = i < count - 1 || isDirectory;
      if (matchesSelf(prefix.toString(), isSegDir)) {
        return true;
      }
    }
    return false;
  }

  private boolean matchesSelf(String relativePath, boolean isDirectory) {
    boolean isIgnored = false;
    for (Rule rule : rules) {
      if (rule.matches(relativePath, isDirectory)) {
        isIgnored = !rule.isNegated;
      }
    }
    return isIgnored;
  }
}
