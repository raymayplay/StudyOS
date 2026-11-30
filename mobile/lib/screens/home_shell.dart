import 'dart:async';

import 'package:material_ui/material_ui.dart';

import '../session.dart';
import 'assistant_screen.dart';
import 'chats_screen.dart';
import 'friends_screen.dart';
import 'today_screen.dart';

enum HomeTab { today, assistant, chats, friends }

class HomeShell extends StatefulWidget {
  const HomeShell({super.key, required this.session});
  final Session session;

  @override
  State<HomeShell> createState() => _HomeShellState();
}

class _HomeShellState extends State<HomeShell> with WidgetsBindingObserver {
  int _index = 0;
  int _unread = 0;
  int _incomingRequests = 0;
  Timer? _poll;

  List<HomeTab> get _tabs => widget.session.user?.isOwner == false
      ? const [HomeTab.chats, HomeTab.friends]
      : const [HomeTab.today, HomeTab.assistant, HomeTab.chats, HomeTab.friends];

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addObserver(this);
    _refreshBadges();
    _poll = Timer.periodic(const Duration(seconds: 10), (_) => _refreshBadges());
  }

  @override
  void dispose() {
    WidgetsBinding.instance.removeObserver(this);
    _poll?.cancel();
    super.dispose();
  }

  @override
  void didChangeAppLifecycleState(AppLifecycleState state) {
    if (state == AppLifecycleState.resumed) {
      _refreshBadges();
      widget.session.refreshUser();
    }
  }

  Future<void> _refreshBadges() async {
    final api = widget.session.api;
    if (api == null) return;
    try {
      final chats = await api.chats();
      final friends = await api.friends();
      if (!mounted) return;
      setState(() {
        _unread = chats.fold(0, (sum, chat) => sum + chat.unread);
        _incomingRequests = friends.incoming.length;
      });
    } catch (_) {
      // Badges are best-effort; screens show connection errors themselves.
    }
  }

  void openTab(HomeTab tab) {
    final index = _tabs.indexOf(tab);
    if (index >= 0) setState(() => _index = index);
  }

  Widget _badge(int count, IconData icon) => Badge(isLabelVisible: count > 0, label: Text(count > 99 ? '99+' : '$count'), child: Icon(icon));

  @override
  Widget build(BuildContext context) {
    final tabs = _tabs;
    final index = _index.clamp(0, tabs.length - 1);
    return Scaffold(
      body: IndexedStack(
        index: index,
        children: [
          for (final tab in tabs)
            switch (tab) {
              HomeTab.today => TodayScreen(session: widget.session, onAskAssistant: () => openTab(HomeTab.assistant)),
              HomeTab.assistant => AssistantScreen(session: widget.session),
              HomeTab.chats => ChatsScreen(session: widget.session, onFindFriends: () => openTab(HomeTab.friends), onChanged: _refreshBadges),
              HomeTab.friends => FriendsScreen(session: widget.session, onChanged: _refreshBadges),
            },
        ],
      ),
      bottomNavigationBar: NavigationBar(
        selectedIndex: index,
        onDestinationSelected: (value) {
          setState(() => _index = value);
          _refreshBadges();
        },
        destinations: [
          for (final tab in tabs)
            switch (tab) {
              HomeTab.today => const NavigationDestination(icon: Icon(Icons.today_outlined), selectedIcon: Icon(Icons.today_rounded), label: 'Today'),
              HomeTab.assistant => const NavigationDestination(icon: Icon(Icons.auto_awesome_outlined), selectedIcon: Icon(Icons.auto_awesome), label: 'Assistant'),
              HomeTab.chats => NavigationDestination(icon: _badge(_unread, Icons.chat_bubble_outline_rounded), selectedIcon: _badge(_unread, Icons.chat_bubble_rounded), label: 'Chats'),
              HomeTab.friends => NavigationDestination(icon: _badge(_incomingRequests, Icons.people_outline_rounded), selectedIcon: _badge(_incomingRequests, Icons.people_rounded), label: 'Friends'),
            },
        ],
      ),
    );
  }
}
