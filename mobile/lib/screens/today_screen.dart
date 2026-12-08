import 'package:material_ui/material_ui.dart';

import '../api/api_client.dart';
import '../api/models.dart';
import '../session.dart';
import '../widgets/common.dart';
import 'profile_sheet.dart';

class TodayScreen extends StatefulWidget {
  const TodayScreen({super.key, required this.session, required this.onAskAssistant});
  final Session session;
  final VoidCallback onAskAssistant;

  @override
  State<TodayScreen> createState() => _TodayScreenState();
}

class _TodayScreenState extends State<TodayScreen> {
  Overview? _overview;
  String? _error;
  bool _loading = true;
  final _hidden = <String>{};

  @override
  void initState() {
    super.initState();
    _load();
  }

  Future<void> _load() async {
    final api = widget.session.api;
    if (api == null) return;
    try {
      final overview = await api.overview();
      if (!mounted) return;
      setState(() {
        _overview = overview;
        _error = null;
        _hidden.clear();
      });
    } on ApiException catch (error) {
      if (mounted) setState(() => _error = error.message);
    } finally {
      if (mounted) setState(() => _loading = false);
    }
  }

  Future<void> _complete(Deadline deadline) async {
    setState(() => _hidden.add(deadline.id));
    final messenger = ScaffoldMessenger.of(context);
    try {
      await widget.session.api!.setAssignmentCompleted(deadline.id, true);
      messenger.showSnackBar(SnackBar(
        behavior: SnackBarBehavior.floating,
        content: Text('Done: ${deadline.title}'),
        action: SnackBarAction(
          label: 'Undo',
          onPressed: () async {
            await widget.session.api?.setAssignmentCompleted(deadline.id, false);
            if (mounted) setState(() => _hidden.remove(deadline.id));
          },
        ),
      ));
    } on ApiException catch (error) {
      if (!mounted) return;
      setState(() => _hidden.remove(deadline.id));
      showMessage(context, error.message);
    }
  }

  String _greeting() {
    final hour = DateTime.now().hour;
    final name = widget.session.user?.displayName.split(' ').first ?? '';
    final part = hour < 12 ? 'Good morning' : hour < 18 ? 'Good afternoon' : 'Good evening';
    return name.isEmpty ? part : '$part, $name';
  }

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    final overview = _overview;
    final deadlines = overview?.deadlines.where((deadline) => !_hidden.contains(deadline.id)).toList() ?? const <Deadline>[];

    return Scaffold(
      appBar: AppBar(
        title: const Text('Today'),
        actions: [IconButton(tooltip: 'Profile', onPressed: () => showProfileSheet(context, widget.session), icon: const Icon(Icons.account_circle_outlined))],
      ),
      body: RefreshIndicator(
        onRefresh: _load,
        child: ListView(
          padding: const EdgeInsets.only(bottom: 24),
          children: [
            Padding(
              padding: const EdgeInsets.fromLTRB(20, 4, 20, 12),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Text(_greeting(), style: theme.textTheme.headlineSmall?.copyWith(fontWeight: FontWeight.w700)),
                  if (overview != null) Text(overview.weekday, style: theme.textTheme.bodyMedium?.copyWith(color: theme.colorScheme.onSurfaceVariant)),
                ],
              ),
            ),
            if (_error != null) ErrorBanner(message: _error!, onRetry: _load),
            if (_loading && overview == null) const Padding(padding: EdgeInsets.all(48), child: Center(child: CircularProgressIndicator())),
            if (overview != null) ...[
              _AskCard(onTap: widget.onAskAssistant),
              const _SectionTitle('Classes today'),
              if (overview.todaysClasses.isEmpty)
                _MutedTile(overview.courseCount == 0 ? 'No classes yet. Ask the assistant to import your UNIPA timetable.' : 'No classes today.')
              else
                for (final meeting in overview.todaysClasses) _ClassTile(meeting),
              const _SectionTitle('Coming up'),
              if (deadlines.isEmpty) const _MutedTile('Nothing due. Enjoy the breathing room.'),
              for (final deadline in deadlines.take(12))
                _DeadlineTile(deadline: deadline, today: overview.today, onComplete: deadline.isExam ? null : () => _complete(deadline)),
              if (overview.studySessions.isNotEmpty) ...[
                const _SectionTitle('Study sessions'),
                for (final session in overview.studySessions.take(5))
                  ListTile(
                    leading: const Icon(Icons.menu_book_rounded),
                    title: Text(session.title),
                    subtitle: Text([
                      if (session.scheduledAt != null) '${relativeDay(session.scheduledAt!, overview.today)} · ${clockTime(session.scheduledAt!)}',
                      '${session.minutes} min',
                      if (session.courseCode.isNotEmpty) session.courseCode,
                    ].join(' · ')),
                  ),
              ],
              if (overview.timetable.isNotEmpty) _WeekTimetable(overview.timetable),
            ],
          ],
        ),
      ),
    );
  }
}

class _AskCard extends StatelessWidget {
  const _AskCard({required this.onTap});
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) {
    final scheme = Theme.of(context).colorScheme;
    return Card(
      margin: const EdgeInsets.symmetric(horizontal: 16, vertical: 4),
      color: scheme.primaryContainer,
      child: ListTile(
        onTap: onTap,
        contentPadding: const EdgeInsets.symmetric(horizontal: 16, vertical: 6),
        leading: Icon(Icons.auto_awesome, color: scheme.onPrimaryContainer),
        title: Text('Ask your study assistant', style: TextStyle(color: scheme.onPrimaryContainer, fontWeight: FontWeight.w600)),
        subtitle: Text('Plan your week, add homework, import UNIPA…', style: TextStyle(color: scheme.onPrimaryContainer.withValues(alpha: 0.8))),
        trailing: Icon(Icons.chevron_right_rounded, color: scheme.onPrimaryContainer),
      ),
    );
  }
}

class _SectionTitle extends StatelessWidget {
  const _SectionTitle(this.text);
  final String text;

  @override
  Widget build(BuildContext context) => Padding(
        padding: const EdgeInsets.fromLTRB(20, 20, 20, 6),
        child: Text(text, style: Theme.of(context).textTheme.titleMedium?.copyWith(fontWeight: FontWeight.w700)),
      );
}

class _MutedTile extends StatelessWidget {
  const _MutedTile(this.text);
  final String text;

  @override
  Widget build(BuildContext context) => Padding(
        padding: const EdgeInsets.symmetric(horizontal: 20, vertical: 6),
        child: Text(text, style: TextStyle(color: Theme.of(context).colorScheme.onSurfaceVariant)),
      );
}

class _ClassTile extends StatelessWidget {
  const _ClassTile(this.meeting);
  final ClassMeeting meeting;

  @override
  Widget build(BuildContext context) {
    final color = hexColor(meeting.color, Theme.of(context).colorScheme.primary);
    return Card(
      margin: const EdgeInsets.symmetric(horizontal: 16, vertical: 4),
      child: IntrinsicHeight(
        child: Row(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            Container(width: 6, decoration: BoxDecoration(color: color, borderRadius: const BorderRadius.horizontal(left: Radius.circular(18)))),
            Expanded(
              child: ListTile(
                title: Text(meeting.courseName.isEmpty ? meeting.courseCode : meeting.courseName, maxLines: 2, overflow: TextOverflow.ellipsis),
                subtitle: Text([meeting.courseCode, if (meeting.location.isNotEmpty) meeting.location].join(' · ')),
                trailing: Text('${meeting.start}\n${meeting.end}', textAlign: TextAlign.right, style: const TextStyle(fontFeatures: [FontFeature.tabularFigures()])),
              ),
            ),
          ],
        ),
      ),
    );
  }
}

class _DeadlineTile extends StatelessWidget {
  const _DeadlineTile({required this.deadline, required this.today, this.onComplete});
  final Deadline deadline;
  final DateTime today;
  final VoidCallback? onComplete;

  @override
  Widget build(BuildContext context) {
    final scheme = Theme.of(context).colorScheme;
    final when = relativeDay(deadline.dueDate, today);
    final overdue = deadline.dueDate.isBefore(DateTime(today.year, today.month, today.day));
    return ListTile(
      leading: deadline.isExam
          ? CircleAvatar(backgroundColor: scheme.tertiaryContainer, child: Icon(Icons.school_rounded, color: scheme.onTertiaryContainer, size: 20))
          : Checkbox(value: false, onChanged: onComplete == null ? null : (_) => onComplete!(), shape: const CircleBorder()),
      title: Text(deadline.title),
      subtitle: Text([deadline.isExam ? 'Exam' : 'Assignment', if (deadline.courseCode.isNotEmpty) deadline.courseCode].join(' · ')),
      trailing: Text(when, style: TextStyle(color: overdue ? scheme.error : scheme.onSurfaceVariant, fontWeight: overdue || when == 'Today' ? FontWeight.w700 : null)),
    );
  }
}

class _WeekTimetable extends StatelessWidget {
  const _WeekTimetable(this.meetings);
  final List<ClassMeeting> meetings;

  @override
  Widget build(BuildContext context) {
    const order = [1, 2, 3, 4, 5, 6, 0];
    final days = order.where((day) => meetings.any((meeting) => meeting.dayOfWeek == day));
    return Card(
      margin: const EdgeInsets.fromLTRB(16, 20, 16, 0),
      clipBehavior: Clip.antiAlias,
      child: ExpansionTile(
        leading: const Icon(Icons.calendar_view_week_rounded),
        title: const Text('Weekly timetable'),
        children: [
          for (final day in days) ...[
            Padding(
              padding: const EdgeInsets.fromLTRB(16, 8, 16, 0),
              child: Align(alignment: Alignment.centerLeft, child: Text(meetings.firstWhere((meeting) => meeting.dayOfWeek == day).day, style: Theme.of(context).textTheme.labelLarge)),
            ),
            for (final meeting in meetings.where((meeting) => meeting.dayOfWeek == day))
              ListTile(
                dense: true,
                leading: CircleAvatar(radius: 5, backgroundColor: hexColor(meeting.color, Theme.of(context).colorScheme.primary)),
                title: Text(meeting.courseCode.isEmpty ? meeting.courseName : '${meeting.courseCode} · ${meeting.courseName}', maxLines: 1, overflow: TextOverflow.ellipsis),
                trailing: Text('${meeting.start}–${meeting.end}'),
              ),
          ],
          const SizedBox(height: 8),
        ],
      ),
    );
  }
}
