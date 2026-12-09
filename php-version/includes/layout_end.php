    </main>
  </div>
</div>

<script>
  function toggleSidebar(open) {
    var sidebar = document.getElementById('app-sidebar');
    var backdrop = document.getElementById('sidebar-backdrop');
    if (!sidebar || !backdrop) return;
    if (open) {
      sidebar.classList.remove('-translate-x-full');
      backdrop.classList.remove('hidden');
    } else {
      sidebar.classList.add('-translate-x-full');
      backdrop.classList.add('hidden');
    }
  }

  function toggleNotif() {
    var panel = document.getElementById('notif-panel');
    if (panel) panel.classList.toggle('hidden');
  }

  document.addEventListener('click', function (e) {
    var wrapper = document.getElementById('notif-wrapper');
    var panel = document.getElementById('notif-panel');
    if (wrapper && panel && !wrapper.contains(e.target)) {
      panel.classList.add('hidden');
    }
  });
</script>
</body>
</html>
