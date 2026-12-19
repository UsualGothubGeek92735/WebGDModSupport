// geode-bridge.cpp
//
// Native messaging host for the WebGDModSupport browser extension.
//
// The extension cannot touch the filesystem or launch apps, so this tiny
// helper does it: it receives a downloaded .geode file over stdin, saves it
// to a mods folder, and hands it to Geode via the OS file association.
//
// Protocol: 4-byte little-endian length + UTF-8 JSON, in both directions.
//   -> {"command":"ping"}
//   <- {"ok":true,"helper":"geode-bridge","version":"1.0.0","targetDir":"..."}
//   -> {"command":"install","fileName":"mod.geode","data":"<base64>"}
//   <- {"ok":true,"path":"...","opened":true}
//
// Build (Linux/macOS):
//   g++ -std=c++17 -O2 -Wall -Wextra native/geode-bridge.cpp -o dist/geode-bridge
// Build (Windows, MinGW):
//   g++ -std=c++17 -O2 native/geode-bridge.cpp -o geode-bridge.exe -lshell32
// Build (Windows, MSVC):
//   cl /std:c++17 /O2 /EHsc native\geode-bridge.cpp shell32.lib

#include <cctype>
#include <cstdint>
#include <cstdio>
#include <cstdlib>
#include <cstring>
#include <filesystem>
#include <map>
#include <string>
#include <vector>

#ifdef _WIN32
#include <fcntl.h>
#include <io.h>
#include <shellapi.h>
#include <windows.h>
#else
#include <unistd.h>
#endif

namespace fs = std::filesystem;

namespace {

// ---------- tiny JSON helpers (flat objects with string values) ----------

std::string jsonEscape(const std::string& input) {
  std::string out;
  out.reserve(input.size() + 8);
  for (char c : input) {
    switch (c) {
      case '"': out += "\\\""; break;
      case '\\': out += "\\\\"; break;
      case '\n': out += "\\n"; break;
      case '\r': out += "\\r"; break;
      case '\t': out += "\\t"; break;
      default:
        if (static_cast<unsigned char>(c) < 0x20) {
          char buffer[8];
          std::snprintf(buffer, sizeof(buffer), "\\u%04x", static_cast<unsigned char>(c));
          out += buffer;
        } else {
          out += c;
        }
    }
  }
  return out;
}

std::map<std::string, std::string> parseFlatObject(const std::string& json) {
  std::map<std::string, std::string> result;
  size_t i = 0;
  const size_t n = json.size();

  auto skipWhitespace = [&] {
    while (i < n && std::isspace(static_cast<unsigned char>(json[i]))) ++i;
  };

  auto parseString = [&](std::string& out) -> bool {
    if (i >= n || json[i] != '"') return false;
    ++i;
    out.clear();
    while (i < n) {
      char c = json[i++];
      if (c == '"') return true;
      if (c != '\\') {
        out += c;
        continue;
      }
      if (i >= n) return false;
      char escape = json[i++];
      switch (escape) {
        case 'n': out += '\n'; break;
        case 'r': out += '\r'; break;
        case 't': out += '\t'; break;
        case 'b': out += '\b'; break;
        case 'f': out += '\f'; break;
        case 'u': {
          if (i + 4 > n) return false;
          unsigned code = std::stoul(json.substr(i, 4), nullptr, 16);
          i += 4;
          if (code < 0x80) {
            out += static_cast<char>(code);
          } else if (code < 0x800) {
            out += static_cast<char>(0xC0 | (code >> 6));
            out += static_cast<char>(0x80 | (code & 0x3F));
          } else {
            out += static_cast<char>(0xE0 | (code >> 12));
            out += static_cast<char>(0x80 | ((code >> 6) & 0x3F));
            out += static_cast<char>(0x80 | (code & 0x3F));
          }
          break;
        }
        default: out += escape;
      }
    }
    return false;
  };

  skipWhitespace();
  if (i >= n || json[i] != '{') return result;
  ++i;
  while (i < n) {
    skipWhitespace();
    if (json[i] == '}') break;
    std::string key;
    if (!parseString(key)) break;
    skipWhitespace();
    if (i >= n || json[i] != ':') break;
    ++i;
    skipWhitespace();
    if (i < n && json[i] == '"') {
      std::string value;
      if (!parseString(value)) break;
      result[key] = value;
    } else {
      // Skip numbers, booleans, null and nested values.
      int depth = 0;
      while (i < n) {
        char c = json[i];
        if (c == '"') {
          std::string ignored;
          if (!parseString(ignored)) return result;
          continue;
        }
        if (c == '{' || c == '[') {
          ++depth;
        } else if (c == '}' || c == ']') {
          if (depth == 0) break;
          --depth;
        } else if (c == ',' && depth == 0) {
          break;
        }
        ++i;
      }
    }
    skipWhitespace();
    if (i < n && json[i] == ',') {
      ++i;
      continue;
    }
  }
  return result;
}

// ---------- native messaging framing ----------

bool readMessage(std::string& out) {
  std::uint32_t length = 0;
  if (std::fread(&length, 1, sizeof(length), stdin) != sizeof(length)) return false;
  out.resize(length);
  return length == 0 || std::fread(out.data(), 1, length, stdin) == length;
}

void writeMessage(const std::string& message) {
  std::uint32_t length = static_cast<std::uint32_t>(message.size());
  std::fwrite(&length, 1, sizeof(length), stdout);
  std::fwrite(message.data(), 1, message.size(), stdout);
  std::fflush(stdout);
}

void writeError(const std::string& error) {
  writeMessage("{\"ok\":false,\"error\":\"" + jsonEscape(error) + "\"}");
}

// ---------- base64 ----------

std::vector<unsigned char> base64Decode(const std::string& input) {
  static const std::string table =
      "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
  std::vector<unsigned char> out;
  out.reserve(input.size() * 3 / 4);
  unsigned value = 0;
  int bits = 0;
  for (char c : input) {
    if (c == '=') break;
    size_t index = table.find(c);
    if (index == std::string::npos) continue;
    value = (value << 6) | static_cast<unsigned>(index);
    bits += 6;
    if (bits >= 8) {
      bits -= 8;
      out.push_back(static_cast<unsigned char>(value >> bits));
    }
  }
  return out;
}

// ---------- filesystem ----------

fs::path targetDir() {
  if (const char* override = std::getenv("WEBGD_MODS_DIR"); override && *override) {
    return fs::path(override);
  }
#ifdef _WIN32
  if (const char* profile = std::getenv("USERPROFILE")) {
    return fs::path(profile) / "Downloads" / "WebGDMods";
  }
#else
  if (const char* home = std::getenv("HOME")) {
    return fs::path(home) / "Downloads" / "WebGDMods";
  }
#endif
  return fs::temp_directory_path() / "WebGDMods";
}

bool endsWithIgnoreCase(const std::string& value, const std::string& suffix) {
  if (value.size() < suffix.size()) return false;
  for (size_t i = 0; i < suffix.size(); ++i) {
    char a = static_cast<char>(std::tolower(static_cast<unsigned char>(value[value.size() - suffix.size() + i])));
    char b = static_cast<char>(std::tolower(static_cast<unsigned char>(suffix[i])));
    if (a != b) return false;
  }
  return true;
}

std::string sanitizeFileName(const std::string& name) {
  std::string base = name;
  size_t slash = base.find_last_of("/\\");
  if (slash != std::string::npos) base = base.substr(slash + 1);

  std::string out;
  for (char c : base) {
    unsigned char u = static_cast<unsigned char>(c);
    if (std::isalnum(u) || c == '.' || c == '_' || c == '-' || c == ' ') out += c;
  }
  while (!out.empty() && out.front() == '.') out.erase(out.begin());
  if (out.size() > 120) out = out.substr(0, 120);
  if (out.empty()) out = "mod.geode";
  if (!endsWithIgnoreCase(out, ".geode")) out += ".geode";
  return out;
}

fs::path uniquePath(const fs::path& dir, const std::string& base) {
  fs::path candidate = dir / base;
  if (!fs::exists(candidate)) return candidate;

  std::string stem = base;
  std::string extension;
  size_t dot = base.find_last_of('.');
  if (dot != std::string::npos) {
    stem = base.substr(0, dot);
    extension = base.substr(dot);
  }
  for (int i = 1; i < 1000; ++i) {
    candidate = dir / (stem + "-" + std::to_string(i) + extension);
    if (!fs::exists(candidate)) return candidate;
  }
  return dir / base;
}

std::string shellQuote(const std::string& value) {
  std::string out = "'";
  for (char c : value) {
    if (c == '\'') out += "'\\''";
    else out += c;
  }
  return out + "'";
}

bool openWithSystem(const fs::path& file) {
#ifdef _WIN32
  HINSTANCE result =
      ShellExecuteW(nullptr, L"open", file.wstring().c_str(), nullptr, nullptr, SW_SHOWNORMAL);
  return reinterpret_cast<INT_PTR>(result) > 32;
#else
  // Never block on the opener: on headless systems xdg-open can wait forever.
#ifdef __APPLE__
  const char* opener = "open";
#else
  const char* opener = "xdg-open";
#endif
  std::string command = std::string(opener) + " " + shellQuote(file.string()) + " >/dev/null 2>&1 &";
  return std::system(command.c_str()) == 0;
#endif
}

// ---------- commands ----------

void handlePing() {
  writeMessage("{\"ok\":true,\"helper\":\"geode-bridge\",\"version\":\"1.0.0\",\"targetDir\":\"" +
               jsonEscape(targetDir().string()) + "\"}");
}

void handleInstall(const std::map<std::string, std::string>& fields) {
  auto fileNameIt = fields.find("fileName");
  auto dataIt = fields.find("data");
  if (fileNameIt == fields.end() || dataIt == fields.end()) {
    writeError("install needs fileName and data");
    return;
  }

  std::string fileName = sanitizeFileName(fileNameIt->second);
  std::vector<unsigned char> bytes = base64Decode(dataIt->second);
  if (bytes.empty()) {
    writeError("the mod file is empty");
    return;
  }

  std::error_code error;
  fs::path dir = targetDir();
  fs::create_directories(dir, error);
  if (error) {
    writeError("could not create " + dir.string() + ": " + error.message());
    return;
  }

  fs::path destination = uniquePath(dir, fileName);
  FILE* file = std::fopen(destination.string().c_str(), "wb");
  if (!file) {
    writeError("could not write " + destination.string());
    return;
  }
  size_t written = std::fwrite(bytes.data(), 1, bytes.size(), file);
  std::fclose(file);
  if (written != bytes.size()) {
    writeError("could not write the whole file");
    return;
  }

  bool opened = openWithSystem(destination);
  writeMessage("{\"ok\":true,\"path\":\"" + jsonEscape(destination.string()) +
               "\",\"opened\":" + (opened ? "true" : "false") + "}");
}

}  // namespace

int main() {
#ifdef _WIN32
  _setmode(_fileno(stdin), _O_BINARY);
  _setmode(_fileno(stdout), _O_BINARY);
#endif

  std::string message;
  while (readMessage(message)) {
    auto fields = parseFlatObject(message);
    std::string command = fields.count("command") ? fields["command"] : "";
    if (command == "ping") {
      handlePing();
    } else if (command == "install") {
      handleInstall(fields);
    } else {
      writeError("unknown command");
    }
  }
  return 0;
}
