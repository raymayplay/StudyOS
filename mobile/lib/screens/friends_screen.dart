import 'dart:async';

import 'package:flutter/services.dart';
import 'package:material_ui/material_ui.dart';

import '../api/api_client.dart';
import '../api/models.dart';
import '../session.dart';
import '../widgets/common.dart';
import 'chat_screen.dart';
import 'profile_sheet.dart';

class FriendsScreen extends StatefulWidget {
  const FriendsScreen({super.key, required this.session, required this.onChanged});
  final Session session;
  final VoidCallback onChanged;

  @override
  State<FriendsScreen> createState() => _FriendsScreenState();
}

class _FriendsScreenState extends State<FriendsScreen> {
  final _search = TextEditingController();
  FriendLists? _lists;
  List<UserSearchResult> _results = const [];
  String? _error;
  Timer? _debounce;
  Timer? _poll;

  @override
  void initState() {
    super.initState();
    _load();
    _poll = Timer.periodic(const Duration(seconds: 15), (_) => _load());
  }

  @override
  void dispose() {
    _debounce?.cancel();
    _poll?.cancel();
    _search.dispose();
    super.dispose();
  }

  Future<void> _load() async {
    final api = widget.session.api;
    if (api == null) return;
    try {
      final lists = await api.friends();
      if (mounted) {
        setState(() {
          _lists = lists;
          _error = null;
        });
      }
    } on ApiException catch (error) {
      if (mounted) setState(() => _error = error.message);
    }
  }

  void _onSearchChanged(String value) {
    _debounce?.cancel();
    _debounce = Timer(const Duration(milliseconds: 300), () async {
      final query = value.trim().replaceFirst('@', '');
      if (query.length < 2) {
        if (mounted) setState(() => _results = const []);
        return;
      }
      try {
        final results = await widget.session.api!.searchUsers(query);
        if (mounted && _search.text.trim().replaceFirst('@', '') == query) setState(() => _results = results);
      } on ApiException catch (error) {
        if (mounted) showMessage(context, error.message);
      }
    });
  }

  Future<void> _act(Future<void> Function() action, String success) async {
    try {
      await action();
      if (mounted && success.isNotEmpty) showMessage(context, success);
    } on ApiException catch (error) {
      if (mounted) showMessage(context, error.message);
    }
    await _load();
    if (_search.text.trim().length >= 2) _onSearchChanged(_search.text);
    widget.onChanged();
  }

  Future<void> _add(String username) => _act(() async {
        final status = await widget.session.api!.requestFriend(username);
        if (mounted) showMessage(context, status == 'friend' ? "You're now friends with @$username!" : 'Friend request sent to @$username.');
      }, '');

  void _openChat(AppUser friend) {
    Navigator.of(context).push(MaterialPageRoute<void>(builder: (_) => ChatScreen(session: widget.session, friend: friend)));
  }

  Future<void> _confirmRemove(AppUser friend) async {
    final confirmed = await showDialog<bool>(
      context: context,
      builder: (context) => AlertDialog(
        title: Text('Remove ${friend.displayName}?'),
        content: const Text('You will stop seeing each other in Chats. You can add them again later.'),
        actions: [
          TextButton(onPressed: () => Navigator.pop(context, false), child: const Text('Cancel')),
          FilledButton(onPressed: () => Navigator.pop(context, true), child: const Text('Remove')),
        ],
      ),
    );
    if (confirmed == true) await _act(() => widget.session.api!.removeFriend(friend.id), 'Removed ${friend.displayName}.');
  }

  @override
  Widget build(BuildContext context) {
    final lists = _lists;
    final me = widget.session.user;
    final theme = Theme.of(context);
    final searching = _search.text.trim().replaceFirst('@', '').length >= 2;

    return Scaffold(
      appBar: AppBar(
        title: const Text('Friends'),
        actions: [IconButton(tooltip: 'Profile', onPressed: () => showProfileSheet(context, widget.session), icon: const Icon(Icons.account_circle_outlined))],
      ),
      body: RefreshIndicator(
        onRefresh: _load,
        child: ListView(
          padding: const EdgeInsets.only(bottom: 24),
          children: [
            Padding(
              padding: const EdgeInsets.fromLTRB(16, 4, 16, 8),
              child: TextField(
                controller: _search,
                autocorrect: false,
                onChanged: (value) {
                  setState(() {});
                  _onSearchChanged(value);
                },
                onSubmitted: (value) {
                  final username = value.trim().replaceFirst('@', '');
                  if (username.isNotEmpty) _add(username);
                },
                textInputAction: TextInputAction.send,
                decoration: InputDecoration(
                  hintText: 'Add a friend by username',
                  prefixIcon: const Icon(Icons.person_search_rounded),
                  suffixIcon: _search.text.isEmpty
                      ? null
                      : IconButton(
                          tooltip: 'Clear',
                          icon: const Icon(Icons.close_rounded),
                          onPressed: () => setState(() {
                            _search.clear();
                            _results = const [];
                          }),
                        ),
                ),
              ),
            ),
            if (me != null && !searching)
              Padding(
                padding: const EdgeInsets.symmetric(horizontal: 20),
                child: Row(children: [
                  Expanded(child: Text('Your username is @${me.username}', style: theme.textTheme.bodySmall?.copyWith(color: theme.colorScheme.onSurfaceVariant))),
                  TextButton.icon(
                    onPressed: () {
                      Clipboard.setData(ClipboardData(text: me.username));
                      showMessage(context, 'Copied. Share it so friends can add you.');
                    },
                    icon: const Icon(Icons.copy_rounded, size: 16),
                    label: const Text('Copy'),
                  ),
                ]),
              ),
            if (_error != null) ErrorBanner(message: _error!, onRetry: _load),
            if (searching) ...[
              const _Header('People'),
              if (_results.isEmpty) const _Muted('No one found yet. Check the spelling, or ask them for their exact username.'),
              for (final result in _results)
                ListTile(
                  leading: UserAvatar(result.user),
                  title: Text(result.user.displayName),
                  subtitle: Text('@${result.user.username}'),
                  trailing: switch (result.relation) {
                    Relation.friend => FilledButton.tonal(onPressed: () => _openChat(result.user), child: const Text('Message')),
                    Relation.requested => const OutlinedButton(onPressed: null, child: Text('Requested')),
                    Relation.incoming => FilledButton(onPressed: () => _act(() => widget.session.api!.acceptFriend(result.user.id), "You're now friends with ${result.user.displayName}!"), child: const Text('Accept')),
                    Relation.none => FilledButton.icon(onPressed: () => _add(result.user.username), icon: const Icon(Icons.person_add_alt_1_rounded, size: 18), label: const Text('Add')),
                  },
                ),
            ],
            if (lists != null && !searching) ...[
              if (lists.incoming.isNotEmpty) ...[
                _Header('Friend requests (${lists.incoming.length})'),
                for (final user in lists.incoming)
                  ListTile(
                    leading: UserAvatar(user),
                    title: Text(user.displayName),
                    subtitle: Text('@${user.username} wants to be friends'),
                    trailing: Row(mainAxisSize: MainAxisSize.min, children: [
                      IconButton(tooltip: 'Decline', onPressed: () => _act(() => widget.session.api!.declineFriend(user.id), ''), icon: const Icon(Icons.close_rounded)),
                      IconButton.filled(tooltip: 'Accept', onPressed: () => _act(() => widget.session.api!.acceptFriend(user.id), "You're now friends with ${user.displayName}!"), icon: const Icon(Icons.check_rounded)),
                    ]),
                  ),
              ],
              _Header('Friends (${lists.friends.length})'),
              if (lists.friends.isEmpty)
                const EmptyState(icon: Icons.group_add_outlined, title: 'Find your classmates', message: 'Type a username above to send a friend request. Once they accept, you can chat.'),
              for (final friend in lists.friends)
                ListTile(
                  onTap: () => _openChat(friend),
                  leading: UserAvatar(friend),
                  title: Text(friend.displayName),
                  subtitle: Text('@${friend.username}'),
                  trailing: PopupMenuButton<String>(
                    tooltip: 'More',
                    onSelected: (value) => value == 'remove' ? _confirmRemove(friend) : _openChat(friend),
                    itemBuilder: (context) => const [
                      PopupMenuItem(value: 'chat', child: Text('Message')),
                      PopupMenuItem(value: 'remove', child: Text('Remove friend')),
                    ],
                  ),
                ),
              if (lists.outgoing.isNotEmpty) ...[
                const _Header('Sent requests'),
                for (final user in lists.outgoing)
                  ListTile(
                    leading: UserAvatar(user),
                    title: Text(user.displayName),
                    subtitle: Text('@${user.username} · waiting'),
                    trailing: TextButton(onPressed: () => _act(() => widget.session.api!.removeFriend(user.id), 'Request cancelled.'), child: const Text('Cancel')),
                  ),
              ],
            ],
          ],
        ),
      ),
    );
  }
}

class _Header extends StatelessWidget {
  const _Header(this.text);
  final String text;

  @override
  Widget build(BuildContext context) => Padding(
        padding: const EdgeInsets.fromLTRB(20, 16, 20, 4),
        child: Text(text, style: Theme.of(context).textTheme.titleSmall?.copyWith(fontWeight: FontWeight.w700)),
      );
}

class _Muted extends StatelessWidget {
  const _Muted(this.text);
  final String text;

  @override
  Widget build(BuildContext context) => Padding(
        padding: const EdgeInsets.symmetric(horizontal: 20, vertical: 8),
        child: Text(text, style: TextStyle(color: Theme.of(context).colorScheme.onSurfaceVariant)),
      );
}
