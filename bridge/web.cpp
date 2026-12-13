// Тонкий адаптер. Логика событий и чтение .plan взяты из исходного архива.
#include <emscripten/bind.h>

#include <algorithm>
#include <array>
#include <chrono>
#include <memory>
#include <stdexcept>
#include <string>
#include <utility>

#include "semester/number.h"
#include "semester/planner.h"

namespace {
using namespace semester;
using namespace std::chrono;
using emscripten::val;

const Date first_date{year{1} / January / 1};
const Date last_date{year{9999} / December / 31};

// В Emscripten этот путь живёт в памяти вкладки. JS сохраняет его в браузере.
Planner open_planner() {
  return Planner(std::make_unique<FileStorage>("/schedule.plan"));
}

std::string iso(Date date) {
  return date < first_date || date > last_date ? "" : format_date(date);
}

template <typename Action> val checked(Action action) {
  try {
    return action();
  } catch (const std::exception &error) {
    auto result = val::object();
    result.set("error", std::string(error.what()));
    return result;
  }
}

val serialize(const Event &event) {
  const auto &info = event.details;
  auto item = val::object();
  item.set("id", std::to_string(event.id));
  item.set("title", info.title);
  item.set("place", info.place);
  item.set("date", format_date(info.date));
  item.set("time", info.time ? format_time(*info.time) : std::string());
  item.set("type", static_cast<int>(info.type));
  item.set("priority", static_cast<int>(info.priority));
  return item;
}

// Для дня, недели и произвольного периода действует один и тот же фильтр.
val list_events(Interval<Date> period, const std::string &type,
                const std::string &priority) {
  auto planner = open_planner();
  Filter filter;
  filter.period = period;
  std::array<unsigned, 5> counts{};
  for (const auto &event : planner.list(filter)) {
    ++counts[0];
    ++counts[static_cast<unsigned>(event.details.type)];
  }
  if (!type.empty())
    filter.type = parse_type(type);
  if (!priority.empty())
    filter.priority = parse_priority(priority);

  auto result = val::object();
  auto items = val::array();
  for (const auto &event : planner.list(filter)) {
    items.call<void>("push", serialize(event));
  }
  result.set("items", items);
  result.set("counts", val::array(counts.begin(), counts.end()));
  result.set("first", iso(std::max(period.first(), first_date)));
  result.set("last", iso(std::min(period.last(), last_date)));
  return result;
}

val get_view(std::string day, bool week, std::string type,
             std::string priority) {
  return checked([&] {
    const Date date = parse_date(day);
    const auto span = week_of(date);
    auto result =
        list_events(week ? span : Interval<Date>{date, date}, type, priority);
    result.set("date", iso(date));
    const days step{week ? 7 : 1};
    result.set("previous", iso(date - step));
    result.set("next", iso(date + step));
    auto dates = val::array();
    for (Date d = span.first(); d <= span.last(); d += days{1}) {
      dates.call<void>("push", iso(d));
    }
    result.set("days", dates);
    return result;
  });
}

val get_range(std::string from, std::string to, std::string type,
              std::string priority) {
  return checked([&] {
    const Date first = parse_date(from);
    const Date last = parse_date(to);
    auto result = list_events(Interval<Date>{first, last}, type, priority);
    const days length = last - first + days{1};
    // Стрелки сдвигают период целиком, сохраняя его длину.
    result.set("previous", iso(first - length));
    result.set("previousEnd", iso(first - days{1}));
    result.set("next", last + length <= last_date ? iso(last + days{1}) : "");
    result.set("nextEnd", iso(last + length));
    return result;
  });
}

// Длинный диапазон можно просматривать частями без ограничения на весь период.
val calendar_page(std::string from, std::string to) {
  return checked([&] {
    const Interval<Date> period{parse_date(from), parse_date(to)};
    const Date end = std::min(period.last(), period.first() + days{41});
    auto dates = val::array();
    for (Date d = period.first(); d <= end; d += days{1}) {
      dates.call<void>("push", iso(d));
    }
    auto result = val::object();
    result.set("dates", dates);
    result.set("more", end < period.last() ? iso(end + days{1}) : "");
    return result;
  });
}

val get_today() {
  return checked([] {
    const auto date = today();
    const auto allowed = event_dates(date);
    auto result = val::object();
    result.set("date", iso(date));
    result.set("min", iso(allowed.first()));
    result.set("max", iso(allowed.last()));
    return result;
  });
}

val month_grid(std::string day) {
  return checked([&] {
    const year_month_day current{parse_date(day)};
    const year_month month = current.year() / current.month();
    const Date first{month / 1};
    const Date start = week_of(first).first();
    const Date finish = week_of(Date{month / last}).last();
    auto result = val::object();
    result.set("first", iso(first));
    result.set("previous", iso(first - days{1}));
    result.set("next", iso(Date{month / last} + days{1}));
    auto dates = val::array();
    for (Date d = start; d <= finish; d += days{1}) {
      dates.call<void>("push", iso(d));
    }
    result.set("dates", dates);
    return result;
  });
}

val update_event(std::string id, std::string title, std::string type,
                 std::string date, std::string time, std::string priority,
                 std::string place) {
  return checked([&] {
    auto planner = open_planner();
    Details info;
    info.title = std::move(title);
    info.type = parse_type(type);
    info.date = parse_date(date);
    if (!time.empty()) {
      info.time = parse_time(time);
    }
    info.priority = parse_priority(priority);
    info.place = std::move(place);
    Id key;
    if (id.empty()) {
      key = planner.add(std::move(info));
    } else {
      key = parse_number<Id>(id, "ID");
      planner.edit(key, std::move(info));
    }
    return serialize(planner.get(key));
  });
}

val delete_event(std::string id) {
  return checked([&] {
    auto planner = open_planner();
    planner.remove(parse_number<Id>(id, "ID"));
    return val::object();
  });
}
} // namespace

EMSCRIPTEN_BINDINGS(semester_planner) {
  emscripten::function("getView", &get_view);
  emscripten::function("getRange", &get_range);
  emscripten::function("getDays", &calendar_page);
  emscripten::function("getToday", &get_today);
  emscripten::function("getMonth", &month_grid);
  emscripten::function("updateEvent", &update_event);
  emscripten::function("deleteEvent", &delete_event);
}
