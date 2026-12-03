import 'dart:async';
import 'dart:convert';

import 'package:http/http.dart' as http;

import 'models.dart';

class ApiException implements Exception {
  const ApiException(this.message, {this.status = 0});
  final String message;
  final int status;

  bool get isUnauthorized => status == 401;

  @override
  String toString() => message;
}

/// Turns what people type ("192.168.1.25:3000", "https://pc.tailnet.ts.net/") into a base URL.
Uri normalizeServerUrl(String input) {
  var value = input.trim();
  if (value.isEmpty) throw const ApiException('Enter your StudyOS server address.');
  if (!RegExp(r'^[a-z]+://', caseSensitive: false).hasMatch(value)) value = 'http://$value';
  final uri = Uri.tryParse(value);
  if (uri == null || uri.host.isEmpty || !(uri.scheme == 'http' || uri.scheme == 'https')) {
    throw const ApiException('That server address does not look right. Example: 192.168.1.25:3000');
  }
  final path = uri.path.replaceAll(RegExp(r'/+$'), '');
  return uri.replace(path: path, query: null, fragment: null);
}

/// Client for the StudyOS mobile API at `<server>/api/mobile`.
class ApiClient {
  ApiClient(this.baseUrl, {this.token, http.Client? client}) : _client = client ?? http.Client();

  final Uri baseUrl;
  String? token;
  final http.Client _client;

  static const _timeout = Duration(seconds: 20);

  Uri _uri(String path, [Map<String, String>? query]) =>
      baseUrl.replace(path: '${baseUrl.path}/api/mobile/$path', queryParameters: query);

  Map<String, String> get _headers => {
        'Content-Type': 'application/json',
        'Accept': 'application/json',
        if (token != null) 'Authorization': 'Bearer $token',
      };

  Future<Map<String, dynamic>> _send(String method, String path, {Object? body, Map<String, String>? query}) async {
    final request = http.Request(method, _uri(path, query))..headers.addAll(_headers);
    if (body != null) request.body = jsonEncode(body);
    http.Response response;
    try {
      response = await http.Response.fromStream(await _client.send(request).timeout(_timeout));
    } on TimeoutException {
      throw const ApiException("StudyOS didn't answer in time. Check that your computer is on and StudyOS is running.");
    } catch (_) {
      throw ApiException("Can't reach StudyOS at ${baseUrl.authority}. Make sure your phone is on the same Wi-Fi (or Tailscale) and StudyOS is running.");
    }
    Map<String, dynamic> data = const {};
    try {
      final decoded = jsonDecode(utf8.decode(response.bodyBytes));
      if (decoded is Map<String, dynamic>) data = decoded;
    } catch (_) {
      if (response.statusCode == 404) throw const ApiException('This server does not have the StudyOS mobile API. Update StudyOS on your computer.', status: 404);
    }
    if (response.statusCode >= 400) {
      throw ApiException(data['error'] as String? ?? 'StudyOS returned an error (${response.statusCode}).', status: response.statusCode);
    }
    return data;
  }

  // ----- Account -----

  Future<AuthResult> login(String username, String password) async {
    final data = await _send('POST', 'auth/login', body: {'username': username, 'password': password});
    return AuthResult(data['token'] as String, AppUser.fromJson(data['user'] as Map<String, dynamic>));
  }

  Future<AuthResult> register(String username, String displayName, String password, {String setupCode = ''}) async {
    final data = await _send('POST', 'auth/register', body: {'username': username, 'displayName': displayName, 'password': password, 'setupCode': setupCode});
    return AuthResult(data['token'] as String, AppUser.fromJson(data['user'] as Map<String, dynamic>));
  }

  Future<void> logout() => _send('POST', 'auth/logout');

  Future<AppUser> me() async => AppUser.fromJson((await _send('GET', 'me'))['user'] as Map<String, dynamic>);

  Future<AppUser> updateDisplayName(String displayName) async =>
      AppUser.fromJson((await _send('PATCH', 'me', body: {'displayName': displayName}))['user'] as Map<String, dynamic>);

  // ----- Workspace (owner) -----

  Future<Overview> overview() async => Overview.fromJson(await _send('GET', 'overview'));

  Future<void> setAssignmentCompleted(String id, bool completed) =>
      _send('POST', 'assignments/${Uri.encodeComponent(id)}/complete', body: {'completed': completed});

  // ----- Friends -----

  Future<FriendLists> friends() async => FriendLists.fromJson(await _send('GET', 'friends'));

  Future<List<UserSearchResult>> searchUsers(String query) async {
    final data = await _send('GET', 'users/search', query: {'q': query});
    return (data['users'] as List? ?? const []).whereType<Map<String, dynamic>>().map(UserSearchResult.fromJson).toList();
  }

  /// Returns "friend" when they had already asked you (so you're now friends), otherwise "requested".
  Future<String> requestFriend(String username) async =>
      (await _send('POST', 'friends/request', body: {'username': username}))['status'] as String? ?? 'requested';

  Future<void> acceptFriend(String userId) => _send('POST', 'friends/${Uri.encodeComponent(userId)}/accept');
  Future<void> declineFriend(String userId) => _send('POST', 'friends/${Uri.encodeComponent(userId)}/decline');
  Future<void> removeFriend(String userId) => _send('DELETE', 'friends/${Uri.encodeComponent(userId)}');

  // ----- Chat -----

  Future<List<ChatSummary>> chats() async {
    final data = await _send('GET', 'chats');
    return (data['chats'] as List? ?? const []).whereType<Map<String, dynamic>>().map(ChatSummary.fromJson).toList();
  }

  /// New messages after [after], plus the highest of my message ids the friend has read.
  Future<({List<ChatMessage> messages, int readUpTo})> messages(String friendId, {int after = 0}) async {
    final data = await _send('GET', 'chats/${Uri.encodeComponent(friendId)}', query: after > 0 ? {'after': '$after'} : null);
    return (
      messages: (data['messages'] as List? ?? const []).whereType<Map<String, dynamic>>().map(ChatMessage.fromJson).toList(),
      readUpTo: (data['readUpTo'] as num?)?.toInt() ?? 0,
    );
  }

  Future<ChatMessage> sendMessage(String friendId, String body) async =>
      ChatMessage.fromJson((await _send('POST', 'chats/${Uri.encodeComponent(friendId)}', body: {'body': body}))['message'] as Map<String, dynamic>);

  // ----- StudyOS agent -----

  Future<AgentTranscript> agentConversation(String id) async =>
      AgentTranscript.fromJson(await _send('GET', 'agent/${Uri.encodeComponent(id)}'));

  /// Sends a message (or approval decisions) and streams the agent's progress.
  Stream<AgentEvent> agent({String? conversationId, String? message, List<Map<String, String>> attachments = const [], Map<String, bool>? approvals}) async* {
    final request = http.Request('POST', _uri('agent'))
      ..headers.addAll({..._headers, 'Accept': 'text/event-stream'})
      ..body = jsonEncode({
        'conversationId': ?conversationId,
        'message': ?message,
        if (message != null) 'attachments': attachments,
        'approvals': ?approvals,
      });
    http.StreamedResponse response;
    try {
      response = await _client.send(request).timeout(_timeout);
    } catch (_) {
      throw ApiException("Can't reach StudyOS at ${baseUrl.authority}.");
    }
    if (response.statusCode >= 400) {
      final text = await response.stream.bytesToString();
      String? error;
      try {
        error = (jsonDecode(text) as Map<String, dynamic>)['error'] as String?;
      } catch (_) {}
      throw ApiException(error ?? 'The assistant is unavailable (${response.statusCode}).', status: response.statusCode);
    }
    yield* parseServerSentEvents(response.stream.transform(utf8.decoder));
  }
}

/// Parses `data: {json}` server-sent events into agent events.
Stream<AgentEvent> parseServerSentEvents(Stream<String> chunks) async* {
  var buffer = '';
  await for (final chunk in chunks) {
    buffer += chunk.replaceAll('\r\n', '\n');
    var boundary = buffer.indexOf('\n\n');
    while (boundary >= 0) {
      final block = buffer.substring(0, boundary);
      buffer = buffer.substring(boundary + 2);
      final data = block.split('\n').where((line) => line.startsWith('data:')).map((line) => line.substring(5).trim()).join('\n');
      if (data.isNotEmpty) {
        try {
          final event = AgentEvent.fromJson(jsonDecode(data) as Map<String, dynamic>);
          if (event != null) yield event;
        } catch (_) {
          // Skip a malformed event and keep reading.
        }
      }
      boundary = buffer.indexOf('\n\n');
    }
  }
}
