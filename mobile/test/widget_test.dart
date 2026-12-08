import 'dart:convert';

import 'package:flutter_test/flutter_test.dart';
import 'package:http/http.dart' as http;
import 'package:http/testing.dart';
import 'package:material_ui/material_ui.dart';
import 'package:studyos_mobile/api/api_client.dart';
import 'package:studyos_mobile/api/models.dart';
import 'package:studyos_mobile/main.dart';
import 'package:studyos_mobile/screens/assistant_screen.dart';
import 'package:studyos_mobile/screens/chat_screen.dart';
import 'package:studyos_mobile/session.dart';

/// In-memory stand-in for the StudyOS mobile API.
class FakeServer {
  FakeServer({this.owner = true});

  final bool owner;
  final requests = <String>[];
  final messages = <Map<String, Object?>>[];
  final outgoing = <Map<String, Object?>>[];
  var agentCalls = 0;
  var readUpTo = 0;
  Map<String, Object?>? lastAgentBody;

  Map<String, Object?> get me => {'id': 'u1', 'username': 'moksh', 'displayName': 'Moksh', 'isOwner': owner};
  final alice = {'id': 'u2', 'username': 'alice', 'displayName': 'Alice Tanaka', 'isOwner': false};

  late final client = MockClient((request) async {
    final path = request.url.path.replaceFirst('/api/mobile/', '');
    requests.add('${request.method} $path');
    final body = request.body.isEmpty ? <String, Object?>{} : jsonDecode(request.body) as Map<String, Object?>;
    http.Response ok(Object data, [int status = 200]) => http.Response(jsonEncode(data), status, headers: {'content-type': 'application/json; charset=utf-8'});

    if (path == 'auth/login') {
      return body['password'] == 'correct-horse' ? ok({'token': 't1', 'user': me}) : ok({'error': 'Wrong username or password.'}, 401);
    }
    if (path == 'me') return ok({'user': me});
    if (path == 'overview') {
      return ok({
        'today': '2026-11-30', 'weekday': 'Monday', 'counts': {'courses': 1},
        'todaysClasses': [{'id': 'm1', 'dayOfWeek': 1, 'day': 'Monday', 'start': '08:30', 'end': '10:15', 'location': 'B105', 'courseCode': 'ENG210', 'courseName': 'Academic Writing', 'color': '#10b981'}],
        'timetable': [], 'studySessions': [],
        'deadlines': [{'id': 'a1', 'kind': 'assignment', 'title': 'Essay draft', 'dueDate': '2026-12-01', 'courseCode': 'ENG210'}],
      });
    }
    if (path == 'chats') return ok({'chats': []});
    if (path == 'friends' && request.method == 'GET') return ok({'friends': [], 'incoming': [], 'outgoing': outgoing});
    if (path == 'users/search') {
      return ok({'users': [if ('alice'.startsWith(request.url.queryParameters['q'] ?? '-')) {...alice, 'relation': outgoing.isEmpty ? 'none' : 'requested'}]});
    }
    if (path == 'friends/request') {
      outgoing.add(alice);
      return ok({'status': 'requested', 'user': alice});
    }
    if (path == 'chats/u2' && request.method == 'GET') {
      final after = int.tryParse(request.url.queryParameters['after'] ?? '') ?? 0;
      return ok({'messages': messages.where((message) => (message['id'] as int) > after).toList(), 'readUpTo': readUpTo});
    }
    if (path == 'chats/u2' && request.method == 'POST') {
      final message = {'id': messages.length + 1, 'senderId': 'u1', 'body': body['body'], 'createdAt': DateTime.now().toUtc().toIso8601String(), 'read': false};
      messages.add(message);
      return ok({'message': message}, 201);
    }
    if (path == 'agent') {
      agentCalls += 1;
      lastAgentBody = body;
      String sse(List<Map<String, Object?>> events) => events.map((event) => 'data: ${jsonEncode(event)}\n\n').join();
      final events = body.containsKey('approvals')
          ? [
              {'type': 'conversation', 'id': '11111111-1111-4111-8111-111111111111'},
              {'type': 'tool', 'callId': 'c2', 'name': 'delete_assignment', 'label': 'Deleting an assignment', 'status': 'done', 'detail': 'Approved'},
              {'type': 'assistant', 'text': 'Deleted **Essay draft**.'},
              {'type': 'done', 'changed': true},
            ]
          : [
              {'type': 'conversation', 'id': '11111111-1111-4111-8111-111111111111'},
              {'type': 'tool', 'callId': 'c1', 'name': 'list_deadlines', 'label': 'Checking deadlines', 'status': 'running'},
              {'type': 'tool', 'callId': 'c1', 'name': 'list_deadlines', 'label': 'Checking deadlines', 'status': 'done', 'detail': '1 item'},
              {'type': 'approval', 'calls': [{'id': 'c2', 'name': 'delete_assignment', 'description': 'Delete the assignment "Essay draft" (due 2026-12-01).'}]},
              {'type': 'done', 'changed': false},
            ];
      return http.Response(sse(events), 200, headers: {'content-type': 'text/event-stream'});
    }
    return ok({'error': 'Not found.'}, 404);
  });
}

Future<Session> signedInSession(FakeServer server) async {
  final store = MemoryStore()
    ..values['server_url'] = '192.168.1.25:3000'
    ..values['auth_token'] = 't1';
  final session = Session(store: store, httpClient: server.client);
  await session.restore();
  return session;
}

void main() {
  group('normalizeServerUrl', () {
    test('adds http:// and strips trailing slashes', () {
      expect(normalizeServerUrl('192.168.1.25:3000').toString(), 'http://192.168.1.25:3000');
      expect(normalizeServerUrl(' https://pc.tail1234.ts.net/ ').toString(), 'https://pc.tail1234.ts.net');
    });
    test('rejects empty or invalid addresses', () {
      expect(() => normalizeServerUrl(''), throwsA(isA<ApiException>()));
      expect(() => normalizeServerUrl('ftp://host'), throwsA(isA<ApiException>()));
    });
  });

  test('server-sent events are parsed even when split across chunks', () async {
    final events = await parseServerSentEvents(Stream.fromIterable([
      'data: {"type":"conversation","id":"abc"}\n',
      '\ndata: {"type":"assis',
      'tant","text":"Hi"}\n\ndata: {"type":"done","changed":true}\n\n',
    ])).toList();
    expect(events, hasLength(3));
    expect((events[0] as AgentConversationEvent).id, 'abc');
    expect((events[1] as AgentTextEvent).text, 'Hi');
    expect((events[2] as AgentDoneEvent).changed, isTrue);
  });

  testWidgets('signing in shows an error for a wrong password, then opens Today', (tester) async {
    final server = FakeServer();
    final session = Session(store: MemoryStore(), httpClient: server.client);
    await session.restore();
    await tester.pumpWidget(StudyOSApp(session: session));
    await tester.pumpAndSettle();

    await tester.enterText(find.widgetWithText(TextFormField, 'Server address'), '192.168.1.25:3000');
    await tester.enterText(find.widgetWithText(TextFormField, 'Username'), 'moksh');
    await tester.enterText(find.widgetWithText(TextFormField, 'Password'), 'wrong');
    await tester.tap(find.widgetWithText(FilledButton, 'Sign in'));
    await tester.pumpAndSettle();
    expect(find.text('Wrong username or password.'), findsOneWidget);

    await tester.enterText(find.widgetWithText(TextFormField, 'Password'), 'correct-horse');
    await tester.tap(find.widgetWithText(FilledButton, 'Sign in'));
    await tester.pumpAndSettle();

    expect(find.text('Good morning, Moksh').evaluate().isNotEmpty || find.textContaining('Moksh').evaluate().isNotEmpty, isTrue);
    expect(find.text('Academic Writing'), findsOneWidget);
    expect(find.text('Essay draft'), findsOneWidget);
    expect(find.text('Tomorrow'), findsOneWidget);
    expect(find.text('Assistant'), findsOneWidget);

    await tester.pumpWidget(const SizedBox());
  });

  testWidgets('friends who are not the owner only get Chats and Friends, and can add someone', (tester) async {
    final server = FakeServer(owner: false);
    final session = await signedInSession(server);
    await tester.pumpWidget(StudyOSApp(session: session));
    await tester.pumpAndSettle();

    expect(find.text('Today'), findsNothing);
    expect(find.text('No chats yet'), findsOneWidget);

    await tester.tap(find.text('Add friends'));
    await tester.pumpAndSettle();
    await tester.enterText(find.byType(TextField).first, 'ali');
    await tester.pump(const Duration(milliseconds: 350));
    await tester.pumpAndSettle();
    expect(find.text('Alice Tanaka'), findsOneWidget);

    await tester.tap(find.widgetWithText(FilledButton, 'Add'));
    await tester.pumpAndSettle();
    expect(server.requests, contains('POST friends/request'));
    expect(find.text('Friend request sent to @alice.'), findsOneWidget);
    expect(find.widgetWithText(OutlinedButton, 'Requested'), findsOneWidget);

    await tester.pumpWidget(const SizedBox());
  });

  testWidgets('chat shows sent messages and picks up new ones by polling', (tester) async {
    final server = FakeServer();
    final session = await signedInSession(server);
    final friend = AppUser.fromJson(server.alice);
    await tester.pumpWidget(MaterialApp(home: ChatScreen(session: session, friend: friend, pollInterval: const Duration(seconds: 1))));
    await tester.pumpAndSettle();
    expect(find.text('Start the conversation'), findsOneWidget);

    await tester.enterText(find.byType(TextField), 'Study at the library at 3?');
    await tester.pump();
    await tester.tap(find.byTooltip('Send'));
    await tester.pumpAndSettle();
    expect(find.text('Study at the library at 3?'), findsOneWidget);

    server.messages.add({'id': 2, 'senderId': 'u2', 'body': 'Yes! See you there', 'createdAt': DateTime.now().toUtc().toIso8601String(), 'read': false});
    await tester.pump(const Duration(seconds: 1));
    await tester.pumpAndSettle();
    expect(find.text('Yes! See you there'), findsOneWidget);
    expect(find.text('Read'), findsNothing);

    // The friend reads my older message: "Read" appears without a new message from me.
    server.readUpTo = 1;
    server.messages.add({'id': 3, 'senderId': 'u2', 'body': 'Bringing snacks', 'createdAt': DateTime.now().toUtc().toIso8601String(), 'read': false});
    await tester.pump(const Duration(seconds: 1));
    await tester.pumpAndSettle();
    expect(find.text('Read'), findsOneWidget);

    await tester.pumpWidget(const SizedBox());
  });

  testWidgets('assistant streams steps and waits for approval before deleting', (tester) async {
    final server = FakeServer();
    final session = await signedInSession(server);
    await tester.pumpWidget(MaterialApp(home: AssistantScreen(session: session)));
    await tester.pumpAndSettle();

    await tester.enterText(find.byType(TextField), 'drop the essay');
    await tester.pump();
    await tester.tap(find.byTooltip('Send'));
    await tester.pumpAndSettle();

    expect(find.text('Checking deadlines · 1 item'), findsOneWidget);
    expect(find.text('Approve before I continue'), findsOneWidget);
    expect(server.agentCalls, 1);

    await tester.tap(find.widgetWithText(FilledButton, 'Approve'));
    await tester.pumpAndSettle();
    expect(server.agentCalls, 2);
    expect(server.lastAgentBody?['approvals'], {'c2': true});
    expect(find.textContaining('Deleted'), findsOneWidget);
    expect(find.text('Approve before I continue'), findsNothing);
    expect(await session.store.read(Session.agentConversationKey), '11111111-1111-4111-8111-111111111111');

    await tester.pumpWidget(const SizedBox());
  });

  test('long pastes go to the assistant as an attachment', () async {
    final server = FakeServer();
    final session = await signedInSession(server);
    await session.api!.agent(message: 'hi', attachments: [{'name': 'Pasted text', 'text': 'DATA100\tIntro'}]).toList();
    expect((server.lastAgentBody?['attachments'] as List).single, {'name': 'Pasted text', 'text': 'DATA100\tIntro'});
  });
}
