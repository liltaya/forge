if(EMSCRIPTEN)
    # The browser demo: an ES module that loads forge_engine.wasm next to it.
    add_executable(forge_wasm wasm_module.cpp)
    target_link_libraries(forge_wasm PRIVATE forge_engine embind)
    set_target_properties(
        forge_wasm PROPERTIES
        OUTPUT_NAME forge_engine
        SUFFIX .mjs
        RUNTIME_OUTPUT_DIRECTORY ${PROJECT_BINARY_DIR}/module
    )
    target_compile_definitions(forge_wasm PRIVATE FORGE_VERSION="${PROJECT_VERSION}")
    target_link_options(
        forge_wasm PRIVATE
        -sMODULARIZE -sEXPORT_ES6 -sENVIRONMENT=worker,node -sFILESYSTEM=0
    )
    return()
endif()

find_package(Python COMPONENTS Interpreter Development.Module REQUIRED)
find_package(pybind11 CONFIG REQUIRED)

pybind11_add_module(_engine python_module.cpp)
target_link_libraries(_engine PRIVATE forge_engine)
target_compile_definitions(_engine PRIVATE FORGE_VERSION="${PROJECT_VERSION}")

install(TARGETS _engine LIBRARY DESTINATION forge)
