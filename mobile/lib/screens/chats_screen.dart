import 'dart:async';

import 'package:material_ui/material_ui.dart';

import '../api/api_client.dart';
import '../api/models.dart';
import '../session.dart';
import '../widgets/common.dart';
import 'chat_screen.dart';
import 'profile_sheet.dart';

class ChatsScreen extends StatefulWidget {
  const ChatsScreen({super.key, required this.session, required this.onFindFriends, required this.onChanged});
  final Session session;
  final VoidCallback onFindFriends;
  final VoidCallback onChanged;

  @override
  State<ChatsScreen> createState() => _ChatsScreenState();
}

class _ChatsScreenState extends State<ChatsScreen> {
  List<ChatSummary>? _chats;
  String? _error;
  Timer? _poll;

  @override
  void initState() {
    super.initState();
    _load();
    _poll = Timer.periodic(const Duration(seconds: 6), (_) => _load());
  }

  @override
  void dispose() {
    _poll?.cancel();
    super.dispose();
  }

  Future<void> _load() async {
    final api = widget.session.api;
    if (api == null) return;
    try {
      final chats = await api.chats();
      if (mounted) {
        setState(() {
          _chats = chats;
          _error = null;
        });
      }
    } on ApiException catch (error) {
      if (mounted) setState(() => _error = error.message);
    }
  }

  Future<void> _open(AppUser friend) async {
    await Navigator.of(context).push(MaterialPageRoute<void>(builder: (_) => ChatScreen(session: widget.session, friend: friend)));
    await _load();
    widget.onChanged();
  }

  @override
  Widget build(BuildContext context) {
    final chats = _chats;
    final theme = Theme.of(context);
    return Scaffold(
      appBar: AppBar(
        title: const Text('Chats'),
        actions: [IconButton(tooltip: 'Profile', onPressed: () => showProfileSheet(context, widget.session), icon: const Icon(Icons.account_circle_outlined))],
      ),
      body: RefreshIndicator(
        onRefresh: _load,
        child: ListView(
          children: [
            if (_error != null) ErrorBanner(message: _error!, onRetry: _load),
            if (chats == null && _error == null) const Padding(padding: EdgeInsets.all(48), child: Center(child: CircularProgressIndicator())),
            if (chats != null && chats.isEmpty)
              EmptyState(
                icon: Icons.forum_outlined,
                title: 'No chats yet',
                message: 'Add a friend by their username and you can message them here.',
                action: FilledButton.icon(onPressed: widget.onFindFriends, icon: const Icon(Icons.person_add_alt_1_rounded), label: const Text('Add friends')),
              ),
            for (final chat in chats ?? const <ChatSummary>[])
              ListTile(
                onTap: () => _open(chat.friend),
                contentPadding: const EdgeInsets.symmetric(horizontal: 16, vertical: 4),
                leading: UserAvatar(chat.friend, radius: 24),
                title: Text(chat.friend.displayName, style: TextStyle(fontWeight: chat.unread > 0 ? FontWeight.w700 : FontWeight.w500)),
                subtitle: Text(
                  chat.lastMessage == null
                      ? 'Say hi 👋'
                      : '${chat.lastMessage!.senderId == widget.session.user?.id ? 'You: ' : ''}${chat.lastMessage!.body}',
                  maxLines: 1,
                  overflow: TextOverflow.ellipsis,
                  style: TextStyle(color: chat.unread > 0 ? theme.colorScheme.onSurface : theme.colorScheme.onSurfaceVariant),
                ),
                trailing: Column(
                  mainAxisAlignment: MainAxisAlignment.center,
                  crossAxisAlignment: CrossAxisAlignment.end,
                  children: [
                    if (chat.lastMessage != null) Text(_when(chat.lastMessage!.createdAt), style: theme.textTheme.bodySmall),
                    if (chat.unread > 0) ...[const SizedBox(height: 4), Badge(label: Text('${chat.unread}'))],
                  ],
                ),
              ),
          ],
        ),
      ),
    );
  }

  static String _when(DateTime time) {
    final now = DateTime.now();
    if (time.year == now.year && time.month == now.month && time.day == now.day) return clockTime(time);
    return relativeDay(time, now) == 'Yesterday' ? 'Yesterday' : '${time.month}/${time.day}';
  }
}
