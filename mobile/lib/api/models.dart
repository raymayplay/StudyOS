// Data models for the StudyOS mobile API (/api/mobile/*).

String _str(Object? value) => value is String ? value : '';
int _int(Object? value) => value is num ? value.toInt() : 0;
List<Map<String, dynamic>> _list(Object? value) =>
    value is List ? value.whereType<Map<String, dynamic>>().toList() : const [];

class AppUser {
  const AppUser({required this.id, required this.username, required this.displayName, required this.isOwner});

  factory AppUser.fromJson(Map<String, dynamic> json) => AppUser(
        id: _str(json['id']),
        username: _str(json['username']),
        displayName: _str(json['displayName']).isEmpty ? _str(json['username']) : _str(json['displayName']),
        isOwner: json['isOwner'] == true,
      );

  final String id;
  final String username;
  final String displayName;

  /// The owner can open the server's study workspace (Today and Assistant).
  final bool isOwner;

  String get initials {
    final parts = displayName.trim().split(RegExp(r'\s+')).where((part) => part.isNotEmpty).toList();
    if (parts.isEmpty) return '?';
    return parts.take(2).map((part) => part.characters.first.toUpperCase()).join();
  }
}

extension on String {
  Iterable<String> get characters => runes.map(String.fromCharCode);
}

class AuthResult {
  const AuthResult(this.token, this.user);
  final String token;
  final AppUser user;
}

class FriendLists {
  const FriendLists({this.friends = const [], this.incoming = const [], this.outgoing = const []});

  factory FriendLists.fromJson(Map<String, dynamic> json) => FriendLists(
        friends: _list(json['friends']).map(AppUser.fromJson).toList(),
        incoming: _list(json['incoming']).map(AppUser.fromJson).toList(),
        outgoing: _list(json['outgoing']).map(AppUser.fromJson).toList(),
      );

  final List<AppUser> friends;
  final List<AppUser> incoming;
  final List<AppUser> outgoing;
}

/// How a search result relates to the signed-in user.
enum Relation { none, requested, incoming, friend }

class UserSearchResult {
  const UserSearchResult(this.user, this.relation);

  factory UserSearchResult.fromJson(Map<String, dynamic> json) => UserSearchResult(
        AppUser.fromJson(json),
        Relation.values.firstWhere((value) => value.name == json['relation'], orElse: () => Relation.none),
      );

  final AppUser user;
  final Relation relation;
}

class ChatMessage {
  const ChatMessage({required this.id, required this.senderId, required this.body, required this.createdAt, required this.read});

  factory ChatMessage.fromJson(Map<String, dynamic> json) => ChatMessage(
        id: _int(json['id']),
        senderId: _str(json['senderId']),
        body: _str(json['body']),
        createdAt: DateTime.tryParse(_str(json['createdAt']))?.toLocal() ?? DateTime.now(),
        read: json['read'] == true,
      );

  final int id;
  final String senderId;
  final String body;
  final DateTime createdAt;
  final bool read;
}

class ChatSummary {
  const ChatSummary({required this.friend, this.lastMessage, this.unread = 0});

  factory ChatSummary.fromJson(Map<String, dynamic> json) => ChatSummary(
        friend: AppUser.fromJson(json['friend'] as Map<String, dynamic>? ?? const {}),
        lastMessage: json['lastMessage'] is Map<String, dynamic> ? ChatMessage.fromJson(json['lastMessage'] as Map<String, dynamic>) : null,
        unread: _int(json['unread']),
      );

  final AppUser friend;
  final ChatMessage? lastMessage;
  final int unread;
}

class ClassMeeting {
  const ClassMeeting({required this.id, required this.dayOfWeek, required this.day, required this.start, required this.end, required this.location, required this.courseCode, required this.courseName, required this.color});

  factory ClassMeeting.fromJson(Map<String, dynamic> json) => ClassMeeting(
        id: _str(json['id']),
        dayOfWeek: _int(json['dayOfWeek']),
        day: _str(json['day']),
        start: _str(json['start']),
        end: _str(json['end']),
        location: _str(json['location']),
        courseCode: _str(json['courseCode']),
        courseName: _str(json['courseName']),
        color: _str(json['color']),
      );

  final String id;
  final int dayOfWeek;
  final String day;
  final String start;
  final String end;
  final String location;
  final String courseCode;
  final String courseName;

  /// Hex color such as #8b5cf6.
  final String color;
}

class Deadline {
  const Deadline({required this.id, required this.kind, required this.title, required this.dueDate, required this.courseCode, this.priority = ''});

  factory Deadline.fromJson(Map<String, dynamic> json) => Deadline(
        id: _str(json['id']),
        kind: _str(json['kind']),
        title: _str(json['title']),
        dueDate: DateTime.tryParse(_str(json['dueDate'])) ?? DateTime.now(),
        courseCode: _str(json['courseCode']),
        priority: _str(json['priority']),
      );

  final String id;

  /// "exam" or "assignment".
  final String kind;
  final String title;
  final DateTime dueDate;
  final String courseCode;
  final String priority;

  bool get isExam => kind == 'exam';
}

class StudySession {
  const StudySession({required this.id, required this.title, required this.topic, required this.scheduledAt, required this.minutes, required this.courseCode});

  factory StudySession.fromJson(Map<String, dynamic> json) => StudySession(
        id: _str(json['id']),
        title: _str(json['title']),
        topic: _str(json['topic']),
        scheduledAt: DateTime.tryParse(_str(json['scheduledAt'])),
        minutes: _int(json['minutes']),
        courseCode: _str(json['courseCode']),
      );

  final String id;
  final String title;
  final String topic;
  final DateTime? scheduledAt;
  final int minutes;
  final String courseCode;
}

class Overview {
  const Overview({required this.today, required this.weekday, required this.todaysClasses, required this.timetable, required this.deadlines, required this.studySessions, required this.courseCount});

  factory Overview.fromJson(Map<String, dynamic> json) => Overview(
        today: DateTime.tryParse(_str(json['today'])) ?? DateTime.now(),
        weekday: _str(json['weekday']),
        todaysClasses: _list(json['todaysClasses']).map(ClassMeeting.fromJson).toList(),
        timetable: _list(json['timetable']).map(ClassMeeting.fromJson).toList(),
        deadlines: _list(json['deadlines']).map(Deadline.fromJson).toList(),
        studySessions: _list(json['studySessions']).map(StudySession.fromJson).toList(),
        courseCount: _int((json['counts'] as Map<String, dynamic>?)?['courses']),
      );

  /// Today's date on the server, in the student's time zone.
  final DateTime today;
  final String weekday;
  final List<ClassMeeting> todaysClasses;
  final List<ClassMeeting> timetable;
  final List<Deadline> deadlines;
  final List<StudySession> studySessions;
  final int courseCount;
}

// ---------- StudyOS agent ----------

sealed class AgentEvent {
  const AgentEvent();

  static AgentEvent? fromJson(Map<String, dynamic> json) {
    switch (json['type']) {
      case 'conversation':
        return AgentConversationEvent(_str(json['id']));
      case 'assistant':
        return AgentTextEvent(_str(json['text']));
      case 'tool':
        return AgentToolEvent(callId: _str(json['callId']), label: _str(json['label']), status: _str(json['status']), detail: json['detail'] as String?);
      case 'approval':
        return AgentApprovalEvent(_list(json['calls']).map(PendingApproval.fromJson).toList());
      case 'done':
        return AgentDoneEvent(changed: json['changed'] == true);
      case 'error':
        return AgentErrorEvent(_str(json['message']));
    }
    return null;
  }
}

class AgentConversationEvent extends AgentEvent {
  const AgentConversationEvent(this.id);
  final String id;
}

class AgentTextEvent extends AgentEvent {
  const AgentTextEvent(this.text);
  final String text;
}

class AgentToolEvent extends AgentEvent {
  const AgentToolEvent({required this.callId, required this.label, required this.status, this.detail});
  final String callId;
  final String label;

  /// "running", "done", "error", or "pending" (waiting for approval).
  final String status;
  final String? detail;
}

class AgentApprovalEvent extends AgentEvent {
  const AgentApprovalEvent(this.calls);
  final List<PendingApproval> calls;
}

class AgentDoneEvent extends AgentEvent {
  const AgentDoneEvent({required this.changed});
  final bool changed;
}

class AgentErrorEvent extends AgentEvent {
  const AgentErrorEvent(this.message);
  final String message;
}

class PendingApproval {
  const PendingApproval({required this.id, required this.description});

  factory PendingApproval.fromJson(Map<String, dynamic> json) => PendingApproval(id: _str(json['id']), description: _str(json['description']));

  final String id;
  final String description;
}

/// One row in the assistant transcript.
sealed class AgentItem {
  const AgentItem();

  static AgentItem? fromJson(Map<String, dynamic> json) {
    switch (json['kind']) {
      case 'user':
        return AgentUserItem(_str(json['text']));
      case 'assistant':
        return AgentReplyItem(_str(json['text']));
      case 'tool':
        return AgentToolItem(callId: _str(json['callId']), label: _str(json['label']), status: _str(json['status']), detail: json['detail'] as String?);
    }
    return null;
  }
}

class AgentUserItem extends AgentItem {
  const AgentUserItem(this.text, {this.attachmentName});
  final String text;
  final String? attachmentName;
}

class AgentReplyItem extends AgentItem {
  const AgentReplyItem(this.text);
  final String text;
}

class AgentToolItem extends AgentItem {
  const AgentToolItem({required this.callId, required this.label, required this.status, this.detail});
  final String callId;
  final String label;
  final String status;
  final String? detail;
}

class AgentErrorItem extends AgentItem {
  const AgentErrorItem(this.message);
  final String message;
}

class AgentTranscript {
  const AgentTranscript({required this.id, required this.items, required this.pending});

  factory AgentTranscript.fromJson(Map<String, dynamic> json) => AgentTranscript(
        id: _str(json['id']),
        items: _list(json['items']).map(AgentItem.fromJson).whereType<AgentItem>().toList(),
        pending: _list(json['pending']).map(PendingApproval.fromJson).toList(),
      );

  final String id;
  final List<AgentItem> items;
  final List<PendingApproval> pending;
}
