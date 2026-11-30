import 'package:flutter/foundation.dart';
import 'package:flutter_secure_storage/flutter_secure_storage.dart';
import 'package:http/http.dart' as http;

import 'api/api_client.dart';
import 'api/models.dart';

/// Small key-value store. The app uses the iOS Keychain; tests use [MemoryStore].
abstract class KeyValueStore {
  Future<String?> read(String key);
  Future<void> write(String key, String value);
  Future<void> delete(String key);
}

class SecureStore implements KeyValueStore {
  const SecureStore();
  static const _storage = FlutterSecureStorage();

  @override
  Future<String?> read(String key) => _storage.read(key: key);
  @override
  Future<void> write(String key, String value) => _storage.write(key: key, value: value);
  @override
  Future<void> delete(String key) => _storage.delete(key: key);
}

class MemoryStore implements KeyValueStore {
  final values = <String, String>{};
  @override
  Future<String?> read(String key) async => values[key];
  @override
  Future<void> write(String key, String value) async => values[key] = value;
  @override
  Future<void> delete(String key) async => values.remove(key);
}

enum SessionStatus { loading, signedOut, signedIn }

/// Who is signed in, to which StudyOS server.
class Session extends ChangeNotifier {
  Session({required this.store, this.httpClient});

  static const _serverKey = 'server_url';
  static const _tokenKey = 'auth_token';
  static const agentConversationKey = 'agent_conversation';

  final KeyValueStore store;
  final http.Client? httpClient;

  SessionStatus status = SessionStatus.loading;
  ApiClient? api;
  AppUser? user;
  String savedServer = '';

  Future<void> restore() async {
    savedServer = await store.read(_serverKey) ?? '';
    final token = await store.read(_tokenKey);
    if (savedServer.isNotEmpty && token != null) {
      final client = ApiClient(normalizeServerUrl(savedServer), token: token, client: httpClient);
      try {
        user = await client.me();
        api = client;
        status = SessionStatus.signedIn;
        notifyListeners();
        return;
      } on ApiException catch (error) {
        if (error.isUnauthorized) {
          await store.delete(_tokenKey);
        } else {
          // Server unreachable right now: stay signed in and let screens show the error.
          api = client;
          user = null;
          status = SessionStatus.signedIn;
          notifyListeners();
          return;
        }
      }
    }
    status = SessionStatus.signedOut;
    notifyListeners();
  }

  Future<void> signIn({required String server, required String username, required String password, bool createAccount = false, String displayName = '', String setupCode = ''}) async {
    final client = ApiClient(normalizeServerUrl(server), client: httpClient);
    final result = createAccount
        ? await client.register(username.trim(), displayName.trim(), password, setupCode: setupCode.trim())
        : await client.login(username.trim(), password);
    client.token = result.token;
    await store.write(_serverKey, server.trim());
    await store.write(_tokenKey, result.token);
    savedServer = server.trim();
    api = client;
    user = result.user;
    status = SessionStatus.signedIn;
    notifyListeners();
  }

  Future<void> refreshUser() async {
    final client = api;
    if (client == null) return;
    try {
      user = await client.me();
      notifyListeners();
    } on ApiException catch (error) {
      if (error.isUnauthorized) await signOut(remote: false);
    }
  }

  void updateUser(AppUser updated) {
    user = updated;
    notifyListeners();
  }

  Future<void> signOut({bool remote = true}) async {
    if (remote) {
      try {
        await api?.logout();
      } catch (_) {}
    }
    await store.delete(_tokenKey);
    await store.delete(agentConversationKey);
    api = null;
    user = null;
    status = SessionStatus.signedOut;
    notifyListeners();
  }
}
