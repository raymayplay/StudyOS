import 'dart:async';

import 'package:material_ui/material_ui.dart';

import '../api/api_client.dart';
import '../api/models.dart';
import '../session.dart';
import '../widgets/common.dart';

/// Chat with the StudyOS agent. It acts on your workspace with tools; deletions wait for approval.
class AssistantScreen extends StatefulWidget {
  const AssistantScreen({super.key, required this.session});
  final Session session;

  @override
  State<AssistantScreen> createState() => _AssistantScreenState();
}

class _AssistantScreenState extends State<AssistantScreen> {
  final _input = TextEditingController();
  final _scroll = ScrollController();
  final _items = <AgentItem>[];
  List<PendingApproval> _pending = const [];
  final _approved = <String, bool>{};
  String? _conversationId;
  bool _busy = false;
  StreamSubscription<AgentEvent>? _subscription;

  /// Long pastes (for example a UNIPA table) are sent as an attachment instead of the message text.
  static const _pasteThreshold = 3500;

  @override
  void initState() {
    super.initState();
    _restore();
  }

  @override
  void dispose() {
    _subscription?.cancel();
    _input.dispose();
    _scroll.dispose();
    super.dispose();
  }

  Future<void> _restore() async {
    final id = await widget.session.store.read(Session.agentConversationKey);
    final api = widget.session.api;
    if (id == null || api == null) return;
    try {
      final transcript = await api.agentConversation(id);
      if (!mounted) return;
      setState(() {
        _conversationId = transcript.id;
        _items
          ..clear()
          ..addAll(transcript.items);
        _setPending(transcript.pending);
      });
      _scrollToEnd();
    } on ApiException catch (error) {
      if (error.status == 404) await widget.session.store.delete(Session.agentConversationKey);
    }
  }

  void _setPending(List<PendingApproval> calls) {
    _pending = calls;
    _approved
      ..clear()
      ..addEntries(calls.map((call) => MapEntry(call.id, true)));
  }

  void _scrollToEnd() {
    WidgetsBinding.instance.addPostFrameCallback((_) {
      if (_scroll.hasClients) _scroll.animateTo(_scroll.position.maxScrollExtent, duration: const Duration(milliseconds: 250), curve: Curves.easeOut);
    });
  }

  void _newChat() {
    _subscription?.cancel();
    widget.session.store.delete(Session.agentConversationKey);
    setState(() {
      _conversationId = null;
      _items.clear();
      _setPending(const []);
      _busy = false;
    });
  }

  void _send() {
    final text = _input.text.trim();
    if (text.isEmpty || _busy) return;
    final isPaste = text.length > _pasteThreshold;
    final message = isPaste ? 'I pasted something from UNIPA or my notes (attached). Please read it and set things up for me.' : text;
    setState(() {
      _items.add(AgentUserItem(isPaste ? message : text, attachmentName: isPaste ? 'Pasted text' : null));
      _setPending(const []);
    });
    _input.clear();
    _run(widget.session.api!.agent(
      conversationId: _conversationId,
      message: message,
      attachments: isPaste ? [{'name': 'Pasted text', 'text': text.length > 100000 ? text.substring(0, 100000) : text}] : const [],
    ));
  }

  void _resolve(bool approve) {
    final decisions = {for (final call in _pending) call.id: approve && (_approved[call.id] ?? true)};
    setState(() {
      _items.removeWhere((item) => item is AgentToolItem && item.status == 'pending');
      _setPending(const []);
    });
    _run(widget.session.api!.agent(conversationId: _conversationId, approvals: decisions));
  }

  void _run(Stream<AgentEvent> events) {
    setState(() => _busy = true);
    _scrollToEnd();
    _subscription = events.listen(
      (event) {
        setState(() {
          switch (event) {
            case AgentConversationEvent(:final id):
              _conversationId = id;
              widget.session.store.write(Session.agentConversationKey, id);
            case AgentTextEvent(:final text):
              _items.add(AgentReplyItem(text));
            case AgentToolEvent():
              final item = AgentToolItem(callId: event.callId, label: event.label, status: event.status, detail: event.detail);
              final index = _items.indexWhere((existing) => existing is AgentToolItem && existing.callId == event.callId);
              if (index >= 0) {
                _items[index] = item;
              } else {
                _items.add(item);
              }
            case AgentApprovalEvent(:final calls):
              _items.addAll(calls.map((call) => AgentToolItem(callId: call.id, label: call.description, status: 'pending')));
              _setPending(calls);
            case AgentErrorEvent(:final message):
              _items.add(AgentErrorItem(message));
            case AgentDoneEvent():
              break;
          }
        });
        _scrollToEnd();
      },
      onError: (Object error) {
        setState(() {
          _items.add(AgentErrorItem(error is ApiException ? error.message : 'The connection to StudyOS was interrupted.'));
          _busy = false;
        });
      },
      onDone: () {
        if (!mounted) return;
        setState(() {
          _busy = false;
          for (var i = 0; i < _items.length; i++) {
            final item = _items[i];
            if (item is AgentToolItem && item.status == 'running') _items[i] = AgentToolItem(callId: item.callId, label: item.label, status: 'error', detail: 'Interrupted');
          }
        });
      },
    );
  }

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    final running = _items.any((item) => item is AgentToolItem && item.status == 'running');
    return Scaffold(
      appBar: AppBar(
        title: const Text('Assistant'),
        actions: [IconButton(tooltip: 'New chat', onPressed: _newChat, icon: const Icon(Icons.add_comment_outlined))],
      ),
      body: Column(
        children: [
          Expanded(
            child: _items.isEmpty
                ? const SingleChildScrollView(
                    child: EmptyState(
                      icon: Icons.auto_awesome,
                      title: 'Your study assistant',
                      message: 'Just say what you need, like you would to a friend. "Plan my week", "I finished the essay", "DATA100 moved to Thursday 3rd period". You can also paste your UNIPA timetable here.',
                    ),
                  )
                : ListView(
                    controller: _scroll,
                    padding: const EdgeInsets.fromLTRB(12, 8, 12, 12),
                    children: [
                      for (final item in _items) _AgentRow(item),
                      if (_busy && !running)
                        const Padding(
                          padding: EdgeInsets.all(8),
                          child: Row(children: [SizedBox.square(dimension: 14, child: CircularProgressIndicator(strokeWidth: 2)), SizedBox(width: 8), Text('Thinking…')]),
                        ),
                      if (_pending.isNotEmpty && !_busy) _approvalCard(theme),
                    ],
                  ),
          ),
          MessageComposer(controller: _input, busy: _busy, onSend: _send, hint: 'Ask anything…'),
        ],
      ),
    );
  }

  Widget _approvalCard(ThemeData theme) {
    return Card(
      color: theme.colorScheme.tertiaryContainer,
      margin: const EdgeInsets.only(top: 8),
      child: Padding(
        padding: const EdgeInsets.all(14),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Row(children: [Icon(Icons.shield_outlined, color: theme.colorScheme.onTertiaryContainer), const SizedBox(width: 8), Text('Approve before I continue', style: theme.textTheme.titleSmall)]),
            const SizedBox(height: 8),
            for (final call in _pending)
              _pending.length > 1
                  ? CheckboxListTile(
                      contentPadding: EdgeInsets.zero,
                      dense: true,
                      value: _approved[call.id] ?? true,
                      onChanged: (value) => setState(() => _approved[call.id] = value ?? false),
                      title: Text(call.description),
                    )
                  : Text(call.description),
            const SizedBox(height: 10),
            Row(children: [
              FilledButton(onPressed: () => _resolve(true), child: Text(_pending.length > 1 ? 'Approve selected' : 'Approve')),
              const SizedBox(width: 8),
              OutlinedButton(onPressed: () => _resolve(false), child: const Text('Decline')),
            ]),
          ],
        ),
      ),
    );
  }
}

class _AgentRow extends StatelessWidget {
  const _AgentRow(this.item);
  final AgentItem item;

  @override
  Widget build(BuildContext context) {
    final scheme = Theme.of(context).colorScheme;
    switch (item) {
      case AgentUserItem(:final text, :final attachmentName):
        return Bubble(text: text, mine: true, footer: attachmentName == null ? null : '📎 $attachmentName');
      case AgentReplyItem(:final text):
        return Bubble(text: text, mine: false);
      case AgentErrorItem(:final message):
        return Padding(
          padding: const EdgeInsets.symmetric(vertical: 4),
          child: Text(message, style: TextStyle(color: scheme.error)),
        );
      case AgentToolItem(:final label, :final status, :final detail):
        final icon = switch (status) {
          'running' => const SizedBox.square(dimension: 14, child: CircularProgressIndicator(strokeWidth: 2)),
          'done' => Icon(Icons.check_rounded, size: 16, color: Colors.green.shade600),
          'pending' => Icon(Icons.shield_outlined, size: 16, color: scheme.tertiary),
          _ => Icon(Icons.error_outline_rounded, size: 16, color: scheme.error),
        };
        return Padding(
          padding: const EdgeInsets.symmetric(vertical: 3, horizontal: 4),
          child: Row(children: [
            icon,
            const SizedBox(width: 8),
            Expanded(child: Text(detail == null ? label : '$label · $detail', style: TextStyle(color: scheme.onSurfaceVariant, fontSize: 13), maxLines: 2, overflow: TextOverflow.ellipsis)),
          ]),
        );
    }
  }
}

/// Chat bubble shared by the assistant and friend chats. Renders **bold** and bullet lines.
class Bubble extends StatelessWidget {
  const Bubble({super.key, required this.text, required this.mine, this.footer});
  final String text;
  final bool mine;
  final String? footer;

  @override
  Widget build(BuildContext context) {
    final scheme = Theme.of(context).colorScheme;
    final foreground = mine ? scheme.onPrimary : scheme.onSurface;
    return Align(
      alignment: mine ? Alignment.centerRight : Alignment.centerLeft,
      child: Container(
        margin: EdgeInsets.only(top: 4, bottom: 4, left: mine ? 48 : 0, right: mine ? 0 : 48),
        padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 10),
        decoration: BoxDecoration(
          color: mine ? scheme.primary : scheme.surfaceContainerHigh,
          borderRadius: BorderRadius.only(
            topLeft: const Radius.circular(18),
            topRight: const Radius.circular(18),
            bottomLeft: Radius.circular(mine ? 18 : 4),
            bottomRight: Radius.circular(mine ? 4 : 18),
          ),
        ),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            SelectableText.rich(TextSpan(children: _format(text), style: TextStyle(color: foreground, height: 1.35))),
            if (footer != null) Padding(padding: const EdgeInsets.only(top: 4), child: Text(footer!, style: TextStyle(color: foreground.withValues(alpha: 0.75), fontSize: 12))),
          ],
        ),
      ),
    );
  }

  static List<InlineSpan> _format(String text) {
    final spans = <InlineSpan>[];
    final lines = text.split('\n');
    for (var i = 0; i < lines.length; i++) {
      var line = lines[i];
      final bullet = RegExp(r'^\s*(?:[-*•]|\d+\.)\s+').firstMatch(line);
      final heading = RegExp(r'^\s*#{1,4}\s+').firstMatch(line);
      if (bullet != null) {
        spans.add(const TextSpan(text: '•  '));
        line = line.substring(bullet.end);
      } else if (heading != null) {
        line = '**${line.substring(heading.end)}**';
      }
      final parts = line.split(RegExp(r'\*\*'));
      for (var p = 0; p < parts.length; p++) {
        if (parts[p].isNotEmpty) spans.add(TextSpan(text: parts[p], style: p.isOdd ? const TextStyle(fontWeight: FontWeight.w700) : null));
      }
      if (i < lines.length - 1) spans.add(const TextSpan(text: '\n'));
    }
    return spans;
  }
}

/// Text field + send button pinned above the keyboard.
class MessageComposer extends StatelessWidget {
  const MessageComposer({super.key, required this.controller, required this.busy, required this.onSend, required this.hint, this.maxLength});
  final TextEditingController controller;
  final bool busy;
  final VoidCallback onSend;
  final String hint;
  final int? maxLength;

  @override
  Widget build(BuildContext context) {
    final scheme = Theme.of(context).colorScheme;
    return Material(
      color: scheme.surface,
      child: SafeArea(
        top: false,
        child: Padding(
          padding: const EdgeInsets.fromLTRB(12, 8, 8, 8),
          child: Row(
            crossAxisAlignment: CrossAxisAlignment.end,
            children: [
              Expanded(
                child: TextField(
                  controller: controller,
                  minLines: 1,
                  maxLines: 5,
                  maxLength: maxLength,
                  textCapitalization: TextCapitalization.sentences,
                  textInputAction: TextInputAction.newline,
                  decoration: InputDecoration(
                    hintText: hint,
                    counterText: '',
                    isDense: true,
                    contentPadding: const EdgeInsets.symmetric(horizontal: 16, vertical: 12),
                    border: OutlineInputBorder(borderRadius: BorderRadius.circular(24), borderSide: BorderSide.none),
                  ),
                ),
              ),
              const SizedBox(width: 6),
              ListenableBuilder(
                listenable: controller,
                builder: (context, _) => IconButton.filled(
                  tooltip: 'Send',
                  onPressed: busy || controller.text.trim().isEmpty ? null : onSend,
                  icon: busy ? const SizedBox.square(dimension: 18, child: CircularProgressIndicator(strokeWidth: 2)) : const Icon(Icons.arrow_upward_rounded),
                ),
              ),
            ],
          ),
        ),
      ),
    );
  }
}
