import 'dart:async';

import 'package:material_ui/material_ui.dart';

import '../api/api_client.dart';
import '../api/models.dart';
import '../session.dart';
import '../widgets/common.dart';
import 'assistant_screen.dart';

/// One-to-one chat with a friend. New messages arrive by polling every few seconds.
class ChatScreen extends StatefulWidget {
  const ChatScreen({super.key, required this.session, required this.friend, this.pollInterval = const Duration(seconds: 3)});
  final Session session;
  final AppUser friend;
  final Duration pollInterval;

  @override
  State<ChatScreen> createState() => _ChatScreenState();
}

class _ChatScreenState extends State<ChatScreen> {
  final _input = TextEditingController();
  final _messages = <ChatMessage>[];
  bool _loading = true;
  int _readUpTo = 0;
  bool _sending = false;
  String? _error;
  Timer? _poll;

  int get _lastId => _messages.isEmpty ? 0 : _messages.last.id;

  @override
  void initState() {
    super.initState();
    _fetch();
    _poll = Timer.periodic(widget.pollInterval, (_) => _fetch());
  }

  @override
  void dispose() {
    _poll?.cancel();
    _input.dispose();
    super.dispose();
  }

  void _merge(Iterable<ChatMessage> incoming) {
    final known = _messages.map((message) => message.id).toSet();
    _messages.addAll(incoming.where((message) => !known.contains(message.id)));
    _messages.sort((left, right) => left.id.compareTo(right.id));
  }

  Future<void> _fetch() async {
    try {
      final result = await widget.session.api!.messages(widget.friend.id, after: _lastId);
      if (!mounted) return;
      setState(() {
        _merge(result.messages);
        _readUpTo = result.readUpTo;
        _error = null;
      });
    } on ApiException catch (error) {
      if (mounted) setState(() => _error = error.message);
    } finally {
      if (mounted && _loading) setState(() => _loading = false);
    }
  }

  Future<void> _send() async {
    final text = _input.text.trim();
    if (text.isEmpty || _sending) return;
    setState(() => _sending = true);
    try {
      final message = await widget.session.api!.sendMessage(widget.friend.id, text);
      _input.clear();
      if (mounted) setState(() => _merge([message]));
    } on ApiException catch (error) {
      if (mounted) showMessage(context, error.message);
    } finally {
      if (mounted) setState(() => _sending = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final myId = widget.session.user?.id;
    final theme = Theme.of(context);
    // Newest at the bottom, list anchored to the bottom (reverse: true).
    final reversed = _messages.reversed.toList();
    return Scaffold(
      appBar: AppBar(
        titleSpacing: 0,
        title: Row(children: [
          UserAvatar(widget.friend, radius: 18),
          const SizedBox(width: 10),
          Expanded(
            child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
              Text(widget.friend.displayName, overflow: TextOverflow.ellipsis),
              Text('@${widget.friend.username}', style: theme.textTheme.bodySmall?.copyWith(color: theme.colorScheme.onSurfaceVariant)),
            ]),
          ),
        ]),
      ),
      body: Column(
        children: [
          if (_error != null) ErrorBanner(message: _error!, onRetry: _fetch),
          Expanded(
            child: _loading
                ? const Center(child: CircularProgressIndicator())
                : _messages.isEmpty
                    ? SingleChildScrollView(child: EmptyState(icon: Icons.waving_hand_outlined, title: 'Start the conversation', message: 'Say hi to ${widget.friend.displayName}, or plan a study session together.'))
                    : ListView.builder(
                        reverse: true,
                        padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 8),
                        itemCount: reversed.length,
                        itemBuilder: (context, index) {
                          final message = reversed[index];
                          final mine = message.senderId == myId;
                          final older = index + 1 < reversed.length ? reversed[index + 1] : null;
                          final showTime = older == null || message.createdAt.difference(older.createdAt).inMinutes > 10;
                          final isLatestMine = mine && index == reversed.indexWhere((item) => item.senderId == myId);
                          return Column(
                            crossAxisAlignment: mine ? CrossAxisAlignment.end : CrossAxisAlignment.start,
                            children: [
                              if (showTime)
                                Padding(
                                  padding: const EdgeInsets.only(top: 12, bottom: 4),
                                  child: Center(child: Text('${relativeDay(message.createdAt, DateTime.now())} ${clockTime(message.createdAt)}', style: theme.textTheme.bodySmall)),
                                ),
                              Bubble(text: message.body, mine: mine),
                              if (isLatestMine && (message.read || message.id <= _readUpTo)) Padding(padding: const EdgeInsets.only(right: 4), child: Text('Read', style: theme.textTheme.bodySmall)),
                            ],
                          );
                        },
                      ),
          ),
          MessageComposer(controller: _input, busy: _sending, onSend: _send, hint: 'Message', maxLength: 4000),
        ],
      ),
    );
  }
}
