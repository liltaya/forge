find_package(Python COMPONENTS Interpreter Development.Module REQUIRED)
find_package(pybind11 CONFIG REQUIRED)

pybind11_add_module(_engine module.cpp)
target_link_libraries(_engine PRIVATE forge_engine)
target_compile_definitions(_engine PRIVATE FORGE_VERSION="${PROJECT_VERSION}")

install(TARGETS _engine LIBRARY DESTINATION forge)
